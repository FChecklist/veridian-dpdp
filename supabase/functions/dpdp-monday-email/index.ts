// WO-DPDP-011 Step 4 -- the Supabase timer's worker. pg_cron (drizzle/0606)
// posts here twice: Monday 00:30 UTC (06:00 IST) with {"job":"monday"} and
// daily 03:30 UTC (09:00 IST) with {"job":"legal_clocks"}. Vercel is not in
// the path; no browser ever calls this with anything but an unsubscribe.
//
// SECURITY MODEL
//   * Deployed with --no-verify-jwt (the cron sends a Vault secret, not a
//     Supabase JWT). The bearer is checked here: against DPDP_TIMER_SECRET
//     (constant-time) when that function secret is set, otherwise through
//     public.dpdp_timer_check_bearer (drizzle/0608, service_role only),
//     which compares sha256 digests against the SAME Vault secret the cron
//     reads -- so the function works with only the platform-injected env
//     (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) plus Vault. A missing/short
//     bearer, or no secret anywhere, refuses everything (fail closed).
//   * The service-role client is used ONLY inside this function -- never
//     shipped to a browser (WO-011 §0 limit 2). It reaches the dpdp.*
//     logic through the public.dpdp_timer_* wrappers (PostgREST cannot
//     see the dpdp schema).
//   * A person's sign-in link and one-click tokens go ONLY to that
//     person. "Coordinator copied" / "owner told" is a section in the
//     coordinator's/owner's own email, never a CC (a CC would hand one
//     person another person's credentials).
//   * ?action=unsubscribe&t=<token> is the one public path: GET redirects a
//     human to the static page (opening a link changes nothing); POST is
//     the RFC 8058 one-click, which a mail client sends on the user's
//     explicit "unsubscribe" press.
//
// DRY RUN: with no RESEND_API_KEY (or {"dryRun":true}), every email is
// rendered with placeholders in place of the sign-in link and tokens,
// recorded in dpdp.email_send as status 'dry_run' with its subject and
// body, and nothing is minted or sent. One failed send never aborts the
// run; the row is marked 'failed' with the error and the next one
// proceeds. Idempotent per (membership, ISO week): a re-run skips anyone
// already recorded for this week.
//
// ONE PUBLIC MAILBOX (2026-09-29). Every email this function sends goes out
// From "VERIDIAN AI DPDP <dpdp@veridian-aios.com>" with a Reply-To of
// dpdp+mon.<ref>@veridian-aios.com, a "[VERIDIAN DPDP · Monday]" subject
// prefix and X-Veridian-Class/-Ref headers, so a person's reply reaches the
// one inbox already labelled (supabase/functions/_shared/mail-outbound.ts,
// mail-taxonomy.ts). Each sent message also gets one dpdp.mail_outbound row
// (public.dpdp_mail_log_outbound) so a reply can be traced to the membership
// it answers. That log write is best-effort: it can never fail or delay a
// send past a few seconds (see logOutbound).
//
// TWO CLASSES. The weekly digest (and its statutory-only view for someone who has
// stopped the weekly email) goes out as class "monday". The two notices of the
// legal_clocks job -- the 72-hour data-leak clock and the 90-day rights clock --
// go out as class "clock" ("[VERIDIAN DPDP · Statutory]", Reply-To
// dpdp+clk.<ref>@), so a reply to one is filed as a reply to a statutory notice
// (ticket K-...) and not mistaken for a reply to the weekly digest. A reply that
// itself carries a data request or a grievance is raised to that class by the
// inbound classifier whichever of the two it answers. mailClassOf() below is
// the one place that maps a delivery to its class.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2"
import {
  type ActionLinks, type AiChange, type Digest, type LegalClocks, type LegalRecipient, type RenderLinks, type Rendered,
  PLACEHOLDER, isDeliverableAddress, isEmpty, istYmd, listUnsubscribeHeaders, renderDigest, renderDiscoverOnly, renderLeakClock, renderRightsClock, statutorySubset, unsubscribeMailto,
} from "./render.ts"
import {
  type AiStats, type Rpc, aiOnlyChanges, finishEmailAiLink, loadAiChanges, markChangesShown, mintAiLink, newAiStats, parseAiLinkConfig,
} from "./ai-link-email.ts"
import { type IcpBlock, icpBlockUsable } from "./icp-block.ts"
import { type OutboundEnvelope, buildOutbound, foreignSenderWarning, logOutbound, resendPayload, resolveFrom } from "../_shared/mail-outbound.ts"
import { SUPPRESSED_MESSAGE_ID, mailGate } from "../_shared/mail-gate.ts"
import { type MailClass, newRef, withSubjectPrefix } from "../_shared/mail-taxonomy.ts"
import { sendWithBusyRetry } from "../_shared/resend-retry.ts"

const env = (k: string): string => Deno.env.get(k) ?? ""
const SUPABASE_URL = env("SUPABASE_URL")
const SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY")
const TIMER_SECRET = env("DPDP_TIMER_SECRET")
const RESEND_API_KEY = env("RESEND_API_KEY")
const EMAIL_FROM = resolveFrom(env("DPDP_EMAIL_FROM"))
// A stale DPDP_EMAIL_FROM secret naming the old send. subdomain would silently override the new default.
const SENDER_WARNING = foreignSenderWarning(EMAIL_FROM)
if (SENDER_WARNING) console.warn(SENDER_WARNING)
const APP_ORIGIN = (env("APP_ORIGIN") || "https://dpdp.veridian-aios.com").replace(/\/+$/, "")
const FUNCTION_URL = (env("DPDP_FUNCTION_URL") || `${SUPABASE_URL}/functions/v1/dpdp-monday-email`).replace(/\/+$/, "")
const ACTION_PATH = env("DPDP_ACTION_PATH") || "/act/"
// The recipient groups (0775 keys, comma separated) whose members are asked "what do you hold?". Unset = nobody.
const DISCOVER_GROUPS = env("DPDP_DISCOVER_GROUPS").split(",").map((g) => g.trim()).filter(Boolean)
const UNSUBSCRIBE_PATH = env("DPDP_UNSUBSCRIBE_PATH") || "/unsubscribe/"
// The AI work link inside the Monday email (drizzle/0663 + 0664; ai-link-email.ts). Owner, 2026-09-30: the emailed link is
// READ / EDIT / WORK, which is level 1 (read + small edits directly; anything with legal weight is a draft the person confirms).
// FAIL CLOSED: a switch is on only when unset or exactly "1". DPDP_EMAIL_AI_LINK_ENABLED=0 takes the link out of the email;
// DPDP_EMAIL_AI_CHANGES_ENABLED=0 stops listing what the person's AI changed; DPDP_EMAIL_AI_LINK_LEVEL is 1 ONLY when set to exactly "1"
// (unset or anything else: read-only, owner 2026-10-06); DPDP_EMAIL_AI_LINK_DAYS is 1, 7 or 30 (default 7). Emergency: update dpdp.ai_link set
// revoked_at = now() where label = 'Monday email' and revoked_at is null.
const AI = parseAiLinkConfig((k) => env(k).trim())
for (const w of AI.warnings) console.warn(`dpdp-monday-email: ${w}`)
// The ICP block (drizzle/0763 public.dpdp_timer_icp_weekly): this week's Identify / Classify / Prove checklist, the score, last week's open items, the weekly
// snapshot and (a firm) the per-client roll-up, in the Monday e-mail of every whole-organisation member. FAIL OPEN to the old e-mail: on unless
// DPDP_EMAIL_ICP_ENABLED is exactly "0"; if the database call fails the digest still goes out without the block (and without a snapshot) this once.
const ICP_ENABLED = env("DPDP_EMAIL_ICP_ENABLED").trim() !== "0"
const aiRpc = (sb: SupabaseClient): Rpc => (fn, args) => rpc<unknown>(sb, fn, args)
const aiWarn = (m: string) => console.warn(m)

type Summary = {
  job: string
  dryRun: boolean
  digests: number
  sent: number
  dry_run: number
  failed: number
  skipped: number
  /** Organisations the run went through (monday only). */
  orgs: number
  /** True when the time budget ran out before every organisation was done: the retry job continues it. */
  partial: boolean
  /** The AI work link in the email: links made / failed, changes listed / failed to read, changes-only emails sent. A week where the link silently broke shows here. */
  ai: AiStats
  details: Array<{ membershipId: string; to: string; kind: string; status: string; error?: string }>
}

/** Keep the response (and the pg_net row that stores it) small: every failure, at most this many other lines. */
const MAX_DETAIL_LINES = 150
/** Organisations built and delivered at once. Each build is one small call; none can run past the API statement limit. */
const ORG_CONCURRENCY = 4
/** Stop starting new organisations after this long; the request itself may run to 300 s (pg_cron timeout). */
const TIME_BUDGET_MS = 110_000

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

function serviceClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** Env secret if set; otherwise the Vault-backed RPC (0608). Never both, never neither. */
async function bearerOk(req: Request): Promise<boolean> {
  const header = req.headers.get("authorization") ?? ""
  const m = /^Bearer\s+(.+)$/i.exec(header.trim())
  const presented = m?.[1]?.trim() ?? ""
  if (presented.length < 24) return false
  if (TIMER_SECRET) return TIMER_SECRET.length >= 24 && constantTimeEqual(presented, TIMER_SECRET)
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return false
  try {
    const { data, error } = await serviceClient().rpc("dpdp_timer_check_bearer", { p_bearer: presented })
    if (error) { console.error("dpdp_timer_check_bearer failed:", error.message); return false }
    return data === true
  } catch (e) {
    console.error("dpdp_timer_check_bearer threw:", e instanceof Error ? e.message : String(e))
    return false
  }
}

async function rpc<T>(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data as T
}

/** Supabase Auth magic link, generated server-side (WO-011 §2.2 A). Null on failure -- the email then points at "Send me a new link". */
async function mintSignInLink(sb: SupabaseClient, email: string): Promise<string | null> {
  try {
    const { data, error } = await sb.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: `${APP_ORIGIN}/app/` } })
    if (error) { console.warn(`generateLink failed: ${error.message.split(email).join("(address)")}`); return null }
    return data?.properties?.action_link ?? null
  } catch (e) {
    console.warn(`generateLink threw: ${(e instanceof Error ? e.message : String(e)).split(email).join("(address)")}`)
    return null
  }
}

function actionUrl(token: string): string {
  return `${APP_ORIGIN}${ACTION_PATH}#${token}`
}

function unsubscribeUrl(token: string): string {
  return `${FUNCTION_URL}?action=unsubscribe&t=${encodeURIComponent(token)}`
}

async function sendViaResend(to: string, rendered: Rendered, out: OutboundEnvelope): Promise<string> {
  if (!(await mailGate(to, "dpdp-monday-email")).send) return SUPPRESSED_MESSAGE_ID // Test mode: not on the allowlist (drizzle/0735)
  // "Too many requests" is waited out here (resend-retry.ts); the message was not accepted, so asking again cannot send it twice.
  const res = await sendWithBusyRetry(() => fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(resendPayload(to, out, rendered)),
  }))
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Resend ${res.status}: ${JSON.stringify(body).slice(0, 300)}`)
  return String((body as { id?: string }).id ?? "")
}

type RecordResult = { id: string | null; unsubscribeToken?: string; duplicate: boolean }

/**
 * The mail class a delivery goes out as. The legal-clock notices (kind leak_clock / rights_clock, which only the
 * legal_clocks job produces) are "clock"; everything else -- the weekly digest and its statutory-only subset -- is
 * "monday".
 */
function mailClassOf(kind: Deliverable["kind"]): MailClass {
  return kind === "leak_clock" || kind === "rights_clock" ? "clock" : "monday"
}

type Deliverable = {
  orgId: string
  membershipId: string
  identityId: string
  to: string
  kind: "monday_digest" | "statutory" | "leak_clock" | "rights_clock" | "escalation"
  periodKey: string
  obligationIds: string[]
  /** Obligations the recipient may act on from this email (tokens are minted for exactly these). */
  actionableIds: string[]
  /** Nothing is due; the email exists only to tell the person what their AI changed. No new AI work link is minted for it. */
  aiChangesOnly?: boolean
  /** With aiChangesOnly: the changes, loaded once by the caller (an email with an empty list is never sent), and their ids. */
  aiChanges?: AiChange[]
  aiChangeIds?: string[]
  /** This person gets the answer-page link (0780). discoverOnly: the e-mail is nothing but that. */
  discover?: boolean
  discoverOnly?: boolean
  render: (links: RenderLinks) => Rendered
}

/**
 * record -> (mint links, send) -> mark. Never throws: every failure is
 * marked on the row and reported in the summary so one bad address cannot
 * stop the rest of the run.
 */
async function deliver(sb: SupabaseClient, d: Deliverable, dryRun: boolean, summary: Summary): Promise<void> {
  const cls = mailClassOf(d.kind)
  const isDigest = d.kind === "monday_digest"
  const placeholders: RenderLinks = {
    signIn: null, actions: null, unsubscribeUrl: null, appHome: `${APP_ORIGIN}/app/`,
    answerPage: d.discover ? null : undefined,
    // A dry run shows the placeholder, never a minted credential, and reads nothing about the person's AI changes.
    aiLink: isDigest && !d.aiChangesOnly && !d.discoverOnly && AI.linkEnabled
      ? { url: PLACEHOLDER.aiLink, expiresOn: istYmd(new Date(Date.now() + AI.days * 86_400_000).toISOString()), level: AI.level, copyUrl: null, validHours: AI.days * 24, aiPageUrl: `${APP_ORIGIN}/app/#ai-link-settings` }
      : null,
  }
  const base = { p_org_id: d.orgId, p_membership_id: d.membershipId, p_identity_id: d.identityId, p_obligation_ids: d.obligationIds, p_kind: d.kind, p_period_key: d.periodKey, p_to_email: d.to }

  if (dryRun) {
    try {
      const preview = d.render(placeholders)
      // The recorded subject is the one the recipient would see, prefix included.
      const rec = await rpc<RecordResult>(sb, "dpdp_timer_record_email_send", { ...base, p_subject: withSubjectPrefix(cls, preview.subject), p_status: "dry_run", p_body_text: preview.text })
      if (rec.duplicate) { summary.skipped++; summary.details.push({ membershipId: d.membershipId, to: d.to, kind: d.kind, status: "skipped-duplicate" }); return }
      summary.dry_run++
      summary.details.push({ membershipId: d.membershipId, to: d.to, kind: d.kind, status: "dry_run" })
    } catch (e) {
      summary.failed++
      summary.details.push({ membershipId: d.membershipId, to: d.to, kind: d.kind, status: "failed", error: e instanceof Error ? e.message : String(e) })
    }
    return
  }

  // Real send: a reserved/test address is recorded as skipped, never handed
  // to Resend (see isDeliverableAddress in render.ts).
  if (!isDeliverableAddress(d.to)) {
    summary.skipped++
    summary.details.push({ membershipId: d.membershipId, to: d.to, kind: d.kind, status: "skipped-test-address" })
    return
  }

  let rowId: string | null = null
  let minted: Awaited<ReturnType<typeof mintAiLink>> = null
  let delivered = false
  try {
    const preview = d.render(placeholders)
    const rec = await rpc<RecordResult>(sb, "dpdp_timer_record_email_send", { ...base, p_subject: withSubjectPrefix(cls, preview.subject), p_status: "queued" })
    if (rec.duplicate || !rec.id) { summary.skipped++; summary.details.push({ membershipId: d.membershipId, to: d.to, kind: d.kind, status: "skipped-duplicate" }); return }
    rowId = rec.id

    const signIn = await mintSignInLink(sb, d.to)
    let actions: ActionLinks | null = null
    if (d.actionableIds.length) {
      const minted = await rpc<Array<{ obligationId: string; done: string; cannot: string; neverHadAny: string | null }>>(
        sb, "dpdp_timer_issue_action_tokens", { p_membership_id: d.membershipId, p_obligation_ids: d.actionableIds, p_email_send_id: rowId },
      )
      actions = {}
      for (const t of minted) actions[t.obligationId] = { done: actionUrl(t.done), cannot: actionUrl(t.cannot), neverHadAny: t.neverHadAny ? actionUrl(t.neverHadAny) : null }
    }
    const unsub = unsubscribeUrl(rec.unsubscribeToken ?? "")
    // The AI work link goes IN the email (owner, 2026-09-30), and so does what the person's AI changed since last time.
    // The link is made now but retires nothing: last week's stays valid until this email has really gone (finishEmailAiLink).
    minted = isDigest && !d.aiChangesOnly && !d.discoverOnly ? await mintAiLink(aiRpc(sb), AI, APP_ORIGIN, d.membershipId, summary.ai, aiWarn) : null
    const shown = d.aiChanges
      ? { changes: d.aiChanges, ids: d.aiChangeIds ?? [] }
      : (isDigest && !d.discoverOnly) || d.kind === "statutory" ? await loadAiChanges(aiRpc(sb), AI, APP_ORIGIN, d.membershipId, summary.ai, aiWarn) : { changes: [], ids: [] }
    let answerPage: string | undefined
    if (d.discover) {
      try {
        answerPage = `${APP_ORIGIN}${ACTION_PATH}#answer=${await rpc<string>(sb, "dpdp_timer_issue_answer_token", { p_membership_id: d.membershipId, p_email_send_id: rowId })}`
      } catch (e) {
        if (d.discoverOnly) throw e
        console.warn(`answer link not made for ${d.membershipId}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const rendered = d.render({ answerPage, aiLink: minted, aiChanges: shown.changes, signIn, actions, unsubscribeUrl: unsub, appHome: `${APP_ORIGIN}/app/` })
    // One ref per message. It goes in BOTH the Reply-To (class monday, or clock for a
    // legal-clock notice) and the List-Unsubscribe mailto (class data_request), so
    // either reply finds this send. RFC 8058's https one-click POST stays as it was.
    const ref = newRef()
    const out = buildOutbound(cls, rendered.subject, {
      from: EMAIL_FROM,
      ref,
      headers: listUnsubscribeHeaders(unsub, unsubscribeMailto(ref)),
    })
    const messageId = await sendViaResend(d.to, rendered, out)
    delivered = true
    // The message HAS gone. Nothing below may turn it into a "failed" row: the retry would send it a second time. Log it for
    // reply-tracing first, and never let the log affect the send (best-effort, bounded wait, never throws).
    await logOutbound(sb, { ref, cls, to: d.to, subject: out.subject, providerMessageId: messageId || null, membershipId: d.membershipId, orgId: d.orgId })
    try {
      await rpc(sb, "dpdp_timer_mark_email_send_result", { p_id: rowId, p_status: "sent", p_resend_message_id: messageId || null, p_error: null })
    } catch (markErr) {
      // The row stays 'queued', which still blocks a second send this week.
      console.warn(`could not mark ${rowId} sent (the email did go): ${markErr instanceof Error ? markErr.message : String(markErr)}`)
    }
    // Now last week's emailed link can stop working, and the changes listed in this email are reported.
    if (minted) await finishEmailAiLink(aiRpc(sb), d.membershipId, minted.linkId, true, aiWarn)
    await markChangesShown(aiRpc(sb), d.membershipId, shown.ids, aiWarn)
    if (d.aiChangesOnly) summary.ai.aiOnlySent++
    summary.sent++
    summary.details.push({ membershipId: d.membershipId, to: d.to, kind: d.kind, status: "sent" })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    summary.failed++
    summary.details.push({ membershipId: d.membershipId, to: d.to, kind: d.kind, status: "failed", error: message })
    // A link made for an email that never went stops working; the previous one, which someone does hold, keeps working.
    if (minted && !delivered) await finishEmailAiLink(aiRpc(sb), d.membershipId, minted.linkId, false, aiWarn)
    if (rowId) {
      try { await rpc(sb, "dpdp_timer_mark_email_send_result", { p_id: rowId, p_status: "failed", p_resend_message_id: null, p_error: message.slice(0, 2000) }) } catch (markErr) { console.error("mark failed:", markErr) }
    }
  }
}

/**
 * One organisation at a time (2026-09-28): the all-organisation build ran past
 * the API role's 8 s statement limit and took the whole Monday run down with
 * it (HTTP 500, pg_cron still "succeeded"). Here a failure in one organisation
 * is counted and the others carry on; the caller marks the run not-ok and the
 * retry job (drizzle/0654) goes again -- safe, a digest is unique per week.
 */
async function runMonday(sb: SupabaseClient, now: Date, orgId: string | null, dryRun: boolean): Promise<Summary> {
  const summary: Summary = { job: "monday", dryRun, digests: 0, sent: 0, dry_run: 0, failed: 0, skipped: 0, orgs: 0, partial: false, ai: newAiStats(), details: [] }
  const orgIds = orgId ? [orgId] : await rpc<string[]>(sb, "dpdp_timer_org_ids", { p_now: now.toISOString() })
  summary.orgs = orgIds.length
  const deadline = Date.now() + TIME_BUDGET_MS
  const queue = [...orgIds]
  const worker = async () => {
    for (;;) {
      if (Date.now() > deadline) { if (queue.length) summary.partial = true; return }
      const id = queue.shift()
      if (!id) return
      try {
        // WO-DPDP-016 Step 2: issue any missing referral/invite codes for
        // this org's active members BEFORE building its digest, so the
        // ?ref= link in the email is not a dead end for a recipient who has
        // never pressed the in-app Share button. An invite code an owner
        // REVOKED is not re-issued here (0764 section 9).
        // Best-effort: a failure here must not stop the org's actual
        // digest -- the email still sends, just without a personal link
        // this once (dpdp_timer_ensure_link_codes tries again next Monday).
        try {
          await rpc(sb, "dpdp_timer_ensure_link_codes", { p_org_id: id })
        } catch (e) {
          console.warn(`dpdp_timer_ensure_link_codes failed for org ${id}: ${e instanceof Error ? e.message : String(e)}`)
        }
        // 0764 section 11: the digest SQL (0657) still returns the STORED code,
        // even one an owner revoked or one past its expiry. So the live code is
        // asked for separately and replaces it on every digest of this org below.
        // Fail closed: if that call fails, nobody's digest gets an invite line
        // this week, rather than a code that may be revoked.
        let liveInvite: string | null = null
        try {
          liveInvite = await rpc<string | null>(sb, "dpdp_timer_live_invite_code", { p_org_id: id })
        } catch (e) {
          console.warn(`dpdp_timer_live_invite_code failed for org ${id}: ${e instanceof Error ? e.message : String(e)}`)
        }
        const digests = await rpc<Digest[]>(sb, "dpdp_timer_build_monday_digests", { p_now: now.toISOString(), p_org_id: id })
        for (const d of digests) d.inviteCode = liveInvite
        // drizzle/0734: an account that is DUE / GRACE / LOCKED carries one calm "payment is due" line in every e-mail it sends. Best effort:
        // a failure here never withholds the digest (it goes out without the line this once).
        try {
          const due = await rpc<{ state: string; line: string } | null>(sb, "dpdp_timer_billing_due_line", { p_org_id: id })
          if (due?.line) for (const d of digests) d.billingDueLine = due.line
        } catch (e) {
          console.warn(`dpdp_timer_billing_due_line failed for org ${id}: ${e instanceof Error ? e.message : String(e)}`)
        }
        let ask = new Set<string>()
        if (DISCOVER_GROUPS.length) {
          try {
            ask = new Set(await rpc<string[]>(sb, "dpdp_timer_discover_recipients", { p_org_id: id, p_groups: DISCOVER_GROUPS }))
          } catch (e) {
            console.warn(`dpdp_timer_discover_recipients failed for org ${id}: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
        // The weekly ICP block, for the people who may see the whole organisation (never the statutory-only view, never staff). Best effort.
        if (ICP_ENABLED) {
          try {
            const icp = await rpc<IcpBlock>(sb, "dpdp_timer_icp_weekly", { p_org_id: id, p_now: now.toISOString(), p_record: !dryRun })
            if (icpBlockUsable(icp)) {
              const viewers = new Set(icp.viewerMembershipIds ?? [])
              const block: IcpBlock = { ...icp, recorded: !dryRun }
              // each person is shown only the clients THEY act for (the database keys them by membership): never another member's list
              for (const d of digests) {
                if (!d.statutoryOnly && viewers.has(d.membershipId)) {
                  const mine = icp.clientsByViewer?.[d.membershipId]
                  d.icp = { ...block, clientsByViewer: undefined, clients: mine?.clients ?? [], clientTotal: mine?.clientTotal ?? 0 }
                }
              }
            }
          } catch (e) {
            console.warn(`dpdp_timer_icp_weekly failed for org ${id}: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
        await deliverDigests(sb, digests, dryRun, summary, ask)
      } catch (e) {
        summary.failed++
        summary.details.push({ membershipId: "", to: "", kind: "monday_digest", status: "failed", error: `org ${id}: ${e instanceof Error ? e.message : String(e)}` })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(ORG_CONCURRENCY, Math.max(1, orgIds.length)) }, worker))
  if (summary.details.length > MAX_DETAIL_LINES) {
    const failures = summary.details.filter((d) => d.status === "failed")
    summary.details = [...failures, ...summary.details.filter((d) => d.status !== "failed")].slice(0, Math.max(MAX_DETAIL_LINES, failures.length))
  }
  return summary
}

async function deliverDigests(sb: SupabaseClient, digests: Digest[], dryRun: boolean, summary: Summary, ask: Set<string>): Promise<void> {
  summary.digests += digests.length
  // Who has a new privacy notice to read. A database without migration 0799 simply gives nobody.
  const noticeDue = new Set(await rpc<string[]>(sb, "dpdp_timer_notice_due", { p_org_id: digests[0]?.orgId ?? null }).then((ids) => (Array.isArray(ids) ? ids : []), () => [] as string[]))
  for (const raw of digests) {
    if (raw.alreadySentThisWeek) { summary.skipped++; summary.details.push({ membershipId: raw.membershipId, to: raw.email, kind: "monday_digest", status: "skipped-already-sent" }); continue }
    const kind: "monday_digest" | "statutory" = raw.statutoryOnly ? "statutory" : "monday_digest"
    const digest = raw.statutoryOnly ? statutorySubset(raw) : raw
    let only: { changes: AiChange[]; ids: string[] } | null = null
    const discover = !raw.statutoryOnly && ask.has(raw.membershipId)
    if (isEmpty(digest)) {
      // Nothing is due -- but if the person's AI changed something since the last email, WO-013 promises they are told in
      // "their next Monday email", so an email goes out for that alone (a real send only, to a real address, never a dry run).
      // The changes are loaded ONCE, here: an email with an empty list is never sent.
      if (!dryRun && isDeliverableAddress(digest.email)) only = await aiOnlyChanges(aiRpc(sb), AI, APP_ORIGIN, digest.membershipId, summary.ai, aiWarn)
      if (!only && discover) {
        // Nothing due, but this person is asked what they hold. Its own period key, so a re-run sends nothing new.
        await deliver(sb, {
          orgId: digest.orgId, membershipId: digest.membershipId, identityId: digest.identityId, to: digest.email, kind: "monday_digest",
          periodKey: `${digest.weekKey}:discover`, obligationIds: [], actionableIds: [], discover: true, discoverOnly: true,
          render: (links) => renderDiscoverOnly(digest.orgName, links),
        }, dryRun, summary)
        continue
      }
      if (!only) { summary.skipped++; summary.details.push({ membershipId: raw.membershipId, to: raw.email, kind, status: "skipped-nothing-to-say" }); continue }
    }
    const aiChangesOnly = only !== null
    await deliver(sb, {
      orgId: digest.orgId,
      membershipId: digest.membershipId,
      identityId: digest.identityId,
      to: digest.email,
      kind: aiChangesOnly ? "monday_digest" : kind,
      // Its own key, so it does not use up the week's real digest (the unique index is on membership + kind + period).
      periodKey: aiChangesOnly ? `${digest.weekKey}:ai` : digest.weekKey,
      obligationIds: digest.jobs.map((j) => j.obligationId),
      actionableIds: digest.jobs.filter((j) => j.isMine).map((j) => j.obligationId),
      aiChangesOnly,
      discover,
      aiChanges: only?.changes,
      aiChangeIds: only?.ids,
      render: (links) => renderDigest({ ...digest, ...(env("MONDAY_JOBS_FIRST") === "on" ? { jobsFirst: true } : {}), ...(noticeDue.has(digest.membershipId) ? { noticeDue: true } : {}), ...(aiChangesOnly ? { aiChangesOnly: true } : {}) }, links, aiChangesOnly ? "monday_digest" : kind),
    }, dryRun, summary)
  }
}

async function runLegalClocks(sb: SupabaseClient, now: Date, orgId: string | null, dryRun: boolean): Promise<Summary> {
  const summary: Summary = { job: "legal_clocks", dryRun, digests: 0, sent: 0, dry_run: 0, failed: 0, skipped: 0, orgs: 0, partial: false, ai: newAiStats(), details: [] }
  // The second list (migration 0798) when the database has it, else the first one, so this can be deployed before the migration.
  const args = { p_now: now.toISOString(), p_org_id: orgId }
  const clocks = await rpc<LegalClocks>(sb, "dpdp_timer_legal_clocks_v2", args).catch((e) => {
    if (!/could not find|does not exist|PGRST202/i.test(e instanceof Error ? e.message : String(e))) throw e
    return rpc<LegalClocks>(sb, "dpdp_timer_legal_clocks", args)
  })
  for (const leak of clocks.leaks) {
    for (const r of leak.recipients as LegalRecipient[]) {
      summary.digests++
      await deliver(sb, {
        orgId: leak.orgId, membershipId: r.membershipId, identityId: r.identityId, to: r.email,
        kind: "leak_clock", periodKey: `${leak.periodKey}:${r.membershipId}`, obligationIds: [], actionableIds: [],
        render: (links) => renderLeakClock(leak, r, links),
      }, dryRun, summary)
    }
  }
  for (const req of clocks.rights) {
    for (const r of req.recipients as LegalRecipient[]) {
      summary.digests++
      await deliver(sb, {
        orgId: req.orgId, membershipId: r.membershipId, identityId: r.identityId, to: r.email,
        kind: "rights_clock", periodKey: `${req.periodKey}:${r.membershipId}`, obligationIds: [], actionableIds: [],
        render: (links) => renderRightsClock(req, r, links),
      }, dryRun, summary)
    }
  }
  return summary
}

/** ?action=unsubscribe&t=<token>: GET -> the static page (no change yet); POST -> RFC 8058 one-click. */
async function handleUnsubscribe(req: Request, url: URL): Promise<Response> {
  const token = url.searchParams.get("t") ?? ""
  if (!/^[0-9a-f]{32,128}$/i.test(token)) return json({ ok: false, reason: "This link is not valid." }, 400)
  if (req.method === "GET" || req.method === "HEAD") {
    return new Response(null, { status: 302, headers: { Location: `${APP_ORIGIN}${UNSUBSCRIBE_PATH}#${token}`, "Cache-Control": "no-store" } })
  }
  if (req.method !== "POST") return json({ ok: false, reason: "Method not allowed" }, 405)
  try {
    const sb = serviceClient()
    const result = await rpc<{ ok: boolean; reason?: string }>(sb, "dpdp_unsubscribe", { p_token: token })
    return json(result, result.ok ? 200 : 400)
  } catch (e) {
    console.error("unsubscribe failed:", e)
    return json({ ok: false, reason: "Could not process that right now." }, 500)
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const url = new URL(req.url)
  if (url.searchParams.get("action") === "unsubscribe") return handleUnsubscribe(req, url)
  if (req.method !== "POST") return json({ error: "POST only" }, 405)
  if (!(await bearerOk(req))) return json({ error: "unauthorised" }, 401)

  let body: { job?: string; now?: string; orgId?: string; dryRun?: boolean } = {}
  try { body = await req.json() } catch { body = {} }
  const now = body.now ? new Date(body.now) : new Date()
  if (Number.isNaN(now.getTime())) return json({ error: "bad now" }, 400)
  const orgId = typeof body.orgId === "string" && body.orgId ? body.orgId : null
  const dryRun = body.dryRun === true || !RESEND_API_KEY
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ error: "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing" }, 500)

  const sb = serviceClient()
  if (body.job !== "monday" && body.job !== "legal_clocks") return json({ error: "unknown job; expected 'monday' or 'legal_clocks'" }, 400)
  // A run for ONE organisation (a test, a manual re-send) is never logged: it must not mark the week done.
  // The log write is best-effort -- it can never stop the run itself.
  let runId: string | null = null
  if (!orgId) {
    try { runId = await rpc<string>(sb, "dpdp_timer_start_run", { p_job: body.job, p_now: now.toISOString() }) } catch (e) { console.error("start_run failed:", e) }
  }
  const finish = async (s: Summary | null, error: string | null) => {
    if (!runId) return
    try {
      await rpc(sb, "dpdp_timer_finish_run", {
        p_id: runId, p_ok: !error && !!s && s.failed === 0 && !s.partial, p_partial: !!s?.partial, p_orgs: s?.orgs ?? 0, p_digests: s?.digests ?? 0,
        p_sent: s?.sent ?? 0, p_dry_run: s?.dry_run ?? 0, p_failed: s?.failed ?? 0, p_skipped: s?.skipped ?? 0, p_error: error,
      })
    } catch (e) { console.error("finish_run failed:", e) }
  }
  try {
    const summary = body.job === "monday" ? await runMonday(sb, now, orgId, dryRun) : await runLegalClocks(sb, now, orgId, dryRun)
    await finish(summary, null)
    return json(summary)
  } catch (e) {
    console.error("run failed:", e)
    const message = e instanceof Error ? e.message : String(e)
    await finish(null, message)
    return json({ error: message }, 500)
  }
})
