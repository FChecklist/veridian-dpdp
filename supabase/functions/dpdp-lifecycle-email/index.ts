// DPDP sales lifecycle -- the daily reminder run. pg_cron (drizzle/0673, job
// `dpdp-sales-lifecycle`, 04:00 UTC = 09:30 IST) posts {"job":"sales_lifecycle"} here.
//
// WHAT IT SENDS, to the ORGANISATION OWNER only:
//   trial10 / trial3 / trial0   10 days before, 3 days before, and the day the 30-day free trial
//                               ends ("trial ended, your data is safe, access unchanged")
//   renew30 / renew7            30 and 7 days before a yearly plan's anniversary
// The payment-received receipt is NOT sent from here: dpdp-pay sends it the moment its webhook
// books a payment.
//
// WHO IS DUE is decided in the database (public.dpdp_sales_due_reminders), including the rule that
// keeps this from mass-mailing: each reminder has a 3-day catch-up window, so an organisation whose
// trial ended months ago, or whose renewal is months away, is in no window and gets nothing. This
// function only sends what the database lists, once: dpdp_sales_reminder_claim takes a reminder
// before it is sent and dpdp_sales_reminder_mark records the result, so two overlapping runs, or a
// retry, cannot send the same reminder twice. A failed SEND is marked 'failed' and the next day's
// run (still inside the window) tries it again. Anything that goes wrong AFTER Resend accepted the
// mail (the mail-log write, the 'sent' mark) never makes it 'failed': the mark is retried, and the
// send carries an Idempotency-Key (org + reminder key) so even a stale-claim repeat is a no-op at Resend.
// (deliverClaimedReminder in _shared/billing-mail.ts; src/lib/services/dpdp-reminder-delivery.test.ts.)
//
// RECIPIENT GUARD: an address on a reserved domain (example.*, *.test, localhost, ...) is skipped
// without being claimed -- the same isDeliverableAddress rule dpdp-monday-email uses.
//
// DRY RUN: no RESEND_API_KEY (or {"dryRun":true}) renders and counts what WOULD go out and sends
// and records nothing, so adding the key later does not find those reminders already "used".
//
// SECURITY: deployed with verify_jwt FALSE (the cron sends a Vault secret, not a Supabase JWT);
// the bearer is checked here against DPDP_TIMER_SECRET when set, else through
// public.dpdp_timer_check_bearer (drizzle/0608, the same Vault secret the cron reads). A missing or
// short bearer, or no secret anywhere, refuses everything (fail closed). One public mailbox: From
// "VERIDIAN AI DPDP <dpdp@veridian-aios.com>", class sales_chain (trial) / invoice (renewal), so a
// reply is filed in the single inbox already labelled.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2"
import { SUPPRESSED_MESSAGE_ID } from "../_shared/mail-gate.ts"
import { buildOutbound, foreignSenderWarning, logOutbound, resolveFrom } from "../_shared/mail-outbound.ts"
import type { MailClass } from "../_shared/mail-taxonomy.ts"
import { type ReminderKind, REMINDER_KINDS, deliverClaimedReminder, isDeliverableAddress, reminderIdempotencyKey, renderBillingDue, renderReminder, rupees, sendViaResend } from "../_shared/billing-mail.ts"
import { type OwnerInviteClaim, type OwnerInviteDue, runOwnerInvites, runOwnerInviteSends } from "../_shared/owner-invite.ts"
import { type DecisionMailDue, type HistoryMailDue, type MailText, renderDecisionMail, renderHistoryMail, runRecordMails } from "../_shared/record-mail.ts"

const env = (k: string): string => Deno.env.get(k) ?? ""
const SUPABASE_URL = env("SUPABASE_URL")
const SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY")
const TIMER_SECRET = env("DPDP_TIMER_SECRET")
const RESEND_API_KEY = env("RESEND_API_KEY")
const EMAIL_FROM = resolveFrom(env("DPDP_EMAIL_FROM"))
const APP_ORIGIN = (env("APP_ORIGIN") || "https://dpdp.veridian-aios.com").replace(/\/+$/, "")
// DP-03: nothing is e-mailed to a client owner unless this is exactly "on" (owner approval of the wording first).
const OWNER_INVITE_SEND = env("DPDP_OWNER_INVITE_SEND") === "on"
const SENDER_WARNING = foreignSenderWarning(EMAIL_FROM)
if (SENDER_WARNING) console.warn(SENDER_WARNING)

/** Stop starting new sends after this long; the next day's run continues (the window is 3 days). */
const TIME_BUDGET_MS = 100_000

type Due = { yearPaise?: number;
  orgId: string; orgName: string; product: string | null; kind: ReminderKind; reminderKey: string; dueDate: string; daysLeft: number
  ownerEmail: string; ownerMembershipId: string; ownerIdentityId: string
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function constantTimeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a)
  const eb = new TextEncoder().encode(b)
  if (ea.length !== eb.length) return false
  let diff = 0
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i]
  return diff === 0
}

const serviceClient = (): SupabaseClient => createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

async function bearerOk(req: Request): Promise<boolean> {
  const m = /^Bearer\s+(.+)$/i.exec((req.headers.get("authorization") ?? "").trim())
  const presented = m?.[1]?.trim() ?? ""
  if (presented.length < 24) return false
  if (TIMER_SECRET) return TIMER_SECRET.length >= 24 && constantTimeEqual(presented, TIMER_SECRET)
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return false
  try {
    const { data, error } = await serviceClient().rpc("dpdp_timer_check_bearer", { p_bearer: presented })
    return !error && data === true
  } catch {
    return false
  }
}

const classFor = (k: ReminderKind): MailClass => (k.startsWith("renew") ? "invoice" : "sales_chain")

type BillingDue = {
  orgId: string; orgName: string; state: "DUE" | "GRACE" | "LOCKED"; email: string; role: "owner" | "head of department" | "billing contact"
  weekKey: string; line: string; unsubscribeToken: string; finalDownload: boolean
}

// drizzle/0734, job "billing_due" (weekly, pg_cron dpdp-billing-due): the calm "payment for this account is due" note to an account's OWN contacts
// (owner, head of department, billing contact) while it is DUE, in GRACE or LOCKED. They go on for as long as the account is unpaid, and each one
// carries a one-click unsubscribe link (dpdp_unsubscribe, which also writes the audit trail). WHO is due, once per contact per ISO week, and who has
// opted out, is decided in the database (dpdp_billing_due_worklist); this only sends what it lists and reports the result back.
async function runBillingDue(sb: SupabaseClient, dryRun: boolean, started: number) {
  const { data, error } = await sb.rpc("dpdp_billing_due_worklist", { p_dry_run: dryRun })
  if (error) return { ok: false, error: error.message }
  const due = (data as BillingDue[] | null) ?? []
  const summary = { ok: true, job: "billing_due", dryRun, due: due.length, sent: 0, would_send: 0, failed: 0, skipped: 0, partial: false }
  const finalDownloadOrgs = new Set<string>()
  for (const d of due) {
    if (Date.now() - started > TIME_BUDGET_MS) { summary.partial = true; break }
    if (!d.email || !isDeliverableAddress(d.email)) {
      summary.skipped++
      if (!dryRun) await sb.rpc("dpdp_billing_notice_mark", { p_org_id: d.orgId, p_email: d.email, p_week_key: d.weekKey, p_status: "failed" })
      continue
    }
    const rendered = renderBillingDue({
      orgName: d.orgName, state: d.state, line: d.line, role: d.role, payUrl: `${APP_ORIGIN}/app/`, downloadUrl: `${APP_ORIGIN}/app/`,
      unsubscribeUrl: `${APP_ORIGIN}/unsubscribe/#${d.unsubscribeToken}`, finalDownload: d.finalDownload,
    })
    if (dryRun) { summary.would_send++; continue }
    const out = buildOutbound("invoice", rendered.subject, { from: EMAIL_FROM })
    try {
      const messageId = await sendViaResend(RESEND_API_KEY, d.email, out, rendered, `dpdp-billing-due/${d.orgId}/${d.weekKey}/${d.email}`)
      try { await logOutbound(sb, { ref: out.ref, cls: "invoice", to: d.email, subject: out.subject, providerMessageId: messageId || null, membershipId: null, orgId: d.orgId }) } catch { /* the mail is sent; a missing log row must not cause a second one */ }
      await sb.rpc("dpdp_billing_notice_mark", { p_org_id: d.orgId, p_email: d.email, p_week_key: d.weekKey, p_status: "sent" })
      if (d.finalDownload) finalDownloadOrgs.add(d.orgId)
      summary.sent++
    } catch (e) {
      summary.failed++
      await sb.rpc("dpdp_billing_notice_mark", { p_org_id: d.orgId, p_email: d.email, p_week_key: d.weekKey, p_status: "failed" })
      console.warn(`billing_due send failed for org ${d.orgId}: ${e instanceof Error ? e.message.slice(0, 160) : String(e).slice(0, 160)}`)
    }
  }
  for (const orgId of finalDownloadOrgs) await sb.rpc("dpdp_billing_final_download_mark", { p_org_id: orgId })
  console.log(JSON.stringify({ evt: "dpdp-lifecycle-email", job: "billing_due", dryRun, due: summary.due, sent: summary.sent, failed: summary.failed, skipped: summary.skipped }))
  return summary
}

// Job "owner_invite" with sending on (0810, DP-03): claim, send once, mark.
async function runOwnerInviteSend(sb: SupabaseClient) {
  const { data, error } = await sb.rpc("dpdp_owner_invite_due", {})
  if (error) return { ok: false, error: error.message }
  const due = ((data as OwnerInviteDue[] | null) ?? []).filter((d) => isDeliverableAddress(d.toEmail))
  const summary = await runOwnerInviteSends(due, {
    claim: async (id) => {
      const { data: res, error: claimErr } = await sb.rpc("dpdp_owner_invite_claim", { p_membership_id: id })
      if (claimErr) throw new Error(claimErr.message)
      return res as OwnerInviteClaim
    },
    send: async (m, idempotencyKey) => {
      const out = buildOutbound("sales_chain", m.subject, { from: EMAIL_FROM })
      const html = `<p>${m.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n\n/g, "</p><p>")}</p>`
      const messageId = await sendViaResend(RESEND_API_KEY, m.to, out, { subject: m.subject, text: m.text, html }, idempotencyKey)
      if (messageId === SUPPRESSED_MESSAGE_ID) return "held"
      try { await logOutbound(sb, { ref: out.ref, cls: "sales_chain", to: m.to, subject: out.subject, providerMessageId: messageId || null, membershipId: m.membershipId, orgId: null }) } catch { /* the mail is sent */ }
      return "sent"
    },
    mark: async (id, status) => {
      const { error: markErr } = await sb.rpc("dpdp_owner_invite_mark", { p_membership_id: id, p_status: status })
      if (markErr) console.warn(`owner_invite mark failed: ${markErr.message.slice(0, 160)}`)
    },
  }, `${APP_ORIGIN}/app/`)
  console.log(JSON.stringify({ evt: "dpdp-lifecycle-email", job: "owner_invite", dryRun: false, ...summary }))
  return { ok: true, job: "owner_invite", dryRun: false, ...summary }
}

// Job "owner_invite" with sending off (0772, DPDP-026): records what would be sent, for allowlisted addresses only,
// and never calls the mail provider.
async function runOwnerInviteDryRun(sb: SupabaseClient) {
  const { data, error } = await sb.rpc("dpdp_owner_invite_due", {})
  if (error) return { ok: false, error: error.message }
  const summary = await runOwnerInvites((data as OwnerInviteDue[] | null) ?? [], async (m) => {
    const { data: res, error: recErr } = await sb.rpc("dpdp_owner_invite_record_dry_run", { p_membership_id: m.membershipId, p_subject: m.subject, p_body_text: m.text })
    if (recErr) throw new Error(recErr.message)
    const reason = (res as { reason?: string } | null)?.reason
    return reason === "dry_run" ? "recorded" : reason === "duplicate" ? "duplicate" : "blocked"
  }, `${APP_ORIGIN}/app/`)
  console.log(JSON.stringify({ evt: "dpdp-lifecycle-email", job: "owner_invite", dryRun: true, ...summary }))
  return { ok: true, job: "owner_invite", dryRun: true, ...summary }
}

// Jobs "decision_email" (0783) and "history_email" (0784): ALWAYS a dry run, like owner_invite. No schedule posts them yet.
async function runRecordMailDryRun(sb: SupabaseClient, job: "decision_email" | "history_email") {
  const { data, error } = await sb.rpc(job === "decision_email" ? "dpdp_decision_email_due" : "dpdp_history_email_due", {})
  if (error) return { ok: false, error: error.message }
  const record = async (fn: string, args: Record<string, unknown>) => {
    const { data: res, error: recErr } = await sb.rpc(fn, args)
    if (recErr) throw new Error(recErr.message)
    const reason = (res as { reason?: string } | null)?.reason
    return reason === "dry_run" ? "recorded" as const : reason === "duplicate" ? "duplicate" as const : "blocked" as const
  }
  const appUrl = `${APP_ORIGIN}/app/`
  const summary = job === "decision_email"
    ? await runRecordMails((data as DecisionMailDue[] | null) ?? [],
      (d, m: MailText) => record("dpdp_decision_email_record_dry_run", { p_decision_id: d.decisionId, p_membership_id: d.membershipId, p_subject: m.subject, p_body_text: m.text }),
      (d) => renderDecisionMail(d, appUrl))
    : await runRecordMails((data as HistoryMailDue[] | null) ?? [],
      (d, m: MailText) => record("dpdp_history_email_record_dry_run", { p_membership_id: d.membershipId, p_subject: m.subject, p_body_text: m.text }),
      (d) => renderHistoryMail(d, appUrl))
  console.log(JSON.stringify({ evt: "dpdp-lifecycle-email", job, dryRun: true, ...summary }))
  return { ok: true, job, dryRun: true, ...summary }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405)
  if (!(await bearerOk(req))) return json({ error: "Unauthorized" }, 401)
  let body: { job?: string; dryRun?: boolean } = {}
  try {
    body = await req.json()
  } catch { /* an empty body is the same as the default job */ }
  if (body.job && body.job !== "sales_lifecycle" && body.job !== "billing_due" && body.job !== "owner_invite" && body.job !== "decision_email" && body.job !== "history_email") return json({ error: "Unknown job" }, 400)

  const started = Date.now()
  const dryRun = body.dryRun === true || !RESEND_API_KEY
  const sb = serviceClient()
  if (body.job === "owner_invite") return json(OWNER_INVITE_SEND && !dryRun ? await runOwnerInviteSend(sb) : await runOwnerInviteDryRun(sb))
  if (body.job === "decision_email" || body.job === "history_email") return json(await runRecordMailDryRun(sb, body.job))
  if (body.job === "billing_due") return json(await runBillingDue(sb, dryRun, started))

  const { data: priceData } = await sb.rpc("dpdp_billing_prices", {})
  const yearPaise = Number((priceData as { yearPaise?: number } | null)?.yearPaise ?? 0)
  if (!yearPaise) return json({ ok: false, error: "Could not read the price" }, 500)
  const priceLabel = rupees(yearPaise)

  const { data, error } = await sb.rpc("dpdp_sales_due_reminders", {})
  if (error) return json({ ok: false, error: error.message }, 500)
  const due = (data as Due[] | null) ?? []

  const summary = { ok: true, dryRun, due: due.length, sent: 0, would_send: 0, failed: 0, skipped: 0, partial: false, details: [] as Array<{ orgId: string; kind: string; status: string; error?: string }> }
  for (const d of due) {
    if (Date.now() - started > TIME_BUDGET_MS) { summary.partial = true; break }
    if (!REMINDER_KINDS.includes(d.kind) || !d.ownerEmail || !isDeliverableAddress(d.ownerEmail)) { summary.skipped++; continue }
    const rendered = renderReminder({ kind: d.kind, orgName: d.orgName, daysLeft: d.daysLeft, dueDate: d.dueDate, priceLabel: d.yearPaise ? rupees(d.yearPaise) : priceLabel, appUrl: `${APP_ORIGIN}/app/` })
    if (dryRun) { summary.would_send++; summary.details.push({ orgId: d.orgId, kind: d.kind, status: "would_send" }); continue }

    const { data: claim, error: claimErr } = await sb.rpc("dpdp_sales_reminder_claim", { p_org_id: d.orgId, p_reminder_key: d.reminderKey, p_to_email: d.ownerEmail })
    if (claimErr || (claim as { claimed?: boolean } | null)?.claimed !== true) { summary.skipped++; continue }

    const cls = classFor(d.kind)
    const out = buildOutbound(cls, rendered.subject, { from: EMAIL_FROM })
    const result = await deliverClaimedReminder({
      send: () => sendViaResend(RESEND_API_KEY, d.ownerEmail, out, rendered, reminderIdempotencyKey(d.orgId, d.reminderKey)),
      afterSend: async (messageId) => {
        await logOutbound(sb, { ref: out.ref, cls, to: d.ownerEmail, subject: out.subject, providerMessageId: messageId || null, membershipId: d.ownerMembershipId, orgId: d.orgId })
      },
      markSent: async () => {
        const { error } = await sb.rpc("dpdp_sales_reminder_mark", { p_org_id: d.orgId, p_reminder_key: d.reminderKey, p_status: "sent" })
        return !error
      },
      markFailed: async (message) => {
        await sb.rpc("dpdp_sales_reminder_mark", { p_org_id: d.orgId, p_reminder_key: d.reminderKey, p_status: "failed", p_error: message })
      },
    })
    if (result.status === "sent") {
      summary.sent++
      summary.details.push({ orgId: d.orgId, kind: d.kind, status: result.markRecorded ? "sent" : "sent_unrecorded" })
    } else {
      summary.failed++
      summary.details.push({ orgId: d.orgId, kind: d.kind, status: "failed", error: (result.error ?? "").slice(0, 200) })
    }
  }
  summary.details = summary.details.slice(0, 150)
  console.log(JSON.stringify({ evt: "dpdp-lifecycle-email", job: "sales_lifecycle", dryRun, due: summary.due, sent: summary.sent, failed: summary.failed, skipped: summary.skipped }))
  return json(summary)
})
