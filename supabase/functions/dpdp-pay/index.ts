// DPDP online payment through Razorpay -- the Edge Function. Two endpoints, one deploy:
//
//   POST /dpdp-pay            the signed-in ORG OWNER asks to pay online. Creates a Razorpay ORDER (the same
//                             method as Corporate Tambola) and returns what the pay frame needs to open
//                             Razorpay's window. Nothing about a card ever reaches our site or database.
//   POST /dpdp-pay/verify     the browser reports the signed result; checked, then confirmed with Razorpay.
//   POST /dpdp-pay/webhook    Razorpay tells us a payment was captured. Signature-verified,
//                             amount/currency-checked, recorded once, then the existing
//                             dpdp_record_confirmed_payment flips the org active and creates
//                             the referral commission. A receipt email follows. The same message
//                             (authorized / captured / failed / refund.*) is also written into
//                             LEDGER C (ledger.ts, drizzle/0749): every attempt, success AND failure.
//   POST /dpdp-pay/ledger     the platform OWNER's ledger report (JSON, or {"format":"csv"}); the
//                             database refuses anyone who is not the owner (dpdp_owner_ledger).
//   POST /dpdp-pay/ledger-tick  the 30-minute cron (Vault bearer): commission changes and the monthly
//                             figures go to the central ledger (B).
//
// Pure decisions (signature, event reading, amount/currency/idempotency, request bodies) are
// in logic.ts and unit-tested. This file only wires them to fetch and Supabase.
//
// DEPLOY: verify_jwt FALSE. The webhook is called by Razorpay, which cannot send a Supabase
// JWT, so the platform must not refuse it. The create endpoint does its own check: it forwards
// the caller's own Authorization header to the database, where dpdp_pay_begin resolves
// auth.jwt() and refuses anyone who is not an owner of that organisation.
//
// HOW THE MONEY MOVES (the same pattern as every game: Corporate Tambola, Luck by Chance ...; payee: IT Services by Rajat Agarwal, gateway: Razorpay only):
//   product website (this app) -> POST /dpdp-pay -> the order is opened through the central payment service (PAY_SERVICE_URL/api/pay/order, header
//   x-site-key = PAY_SERVICE_KEY, site veridian-aios.com = site code DPD) -> the app opens Razorpay's window inside the registered pay frame (PAY_HOP_URL)
//   -> /verify sends the signed result to the central service, which checks it, asks Razorpay and answers with the facts; DPDP books them here.
// OWNER RULE (2026-11-16, binding for every product): this function makes NO call to Razorpay and holds NO Razorpay API key. No separate Razorpay account
// or KYC exists for DPDP. If the central service is unreachable the payment simply does not start (the app shows the calm "not available right now" line).
//
// SECRETS (Edge function secrets, set by the Owner; none are in this repo and none are ever logged or echoed):
//   PAY_SERVICE_KEY                        -- DPDP's own key for the central service (its hash is registered there for site veridian-aios.com)
//   RAZORPAY_WEBHOOK_SECRET                -- to verify the webhook Razorpay sends us (an inbound signature check, not an API credential)
// Platform-injected: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY. Optional:
// RESEND_API_KEY / DPDP_EMAIL_FROM (the receipt; no key = the receipt is recorded as a dry run),
// APP_ORIGIN (where the customer returns to after paying; default https://dpdp.veridian-aios.com).
//
// WHEN PAY_SERVICE_KEY IS MISSING the function answers 503 {"error":"Online payment is not switched on
// yet","code":"not_enabled"} and the app shows one calm line ("Online payment is not available right now. Please try again in a few minutes, or write to
// dpdp@veridian-aios.com and we will help.") and offers no other way to pay: Razorpay is the only way (Owner decision, 2026-11-02). Nothing breaks before the key is set.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2"
import { buildOutbound, foreignSenderWarning, logOutbound, resolveFrom } from "../_shared/mail-outbound.ts"
import { isDeliverableAddress, renderReceipt, sendViaResend } from "../_shared/billing-mail.ts"
import { CONSENT_REQUIRED_CODE } from "../_shared/terms.ts"
import { type Deps as LedgerDeps, type LedgerEvent, attemptStatusOfEntity, buildAttemptRow, isOtherSiteEvent, ledgerCsv, ledgerTick, parseLedgerEvent, recordLedgerEvent } from "./ledger.ts"
import {
  type AttemptFacts, type CapturedPayment, type Interval, CONSENT_REQUIRED_BODY, buildCentralOrderBody, buildCheckoutOptions, capturedFromCentral, corsHeadersFor, decideWebhook, entityFromCentral,
  httpStatusFor, webhookStatusFor, parseCentralOrder, parseCreateRequest, parseVerifyRequest, parseWebhookEvent, readTermsConsent, receiptFor, txnIdOf,
  verifyWebhookSignature, CENTRAL_SITE, PAYMENT_UNCONFIRMED, asksForOneMessage,
} from "./logic.ts"

const env = (k: string): string => Deno.env.get(k) ?? ""
const SUPABASE_URL = env("SUPABASE_URL")
const ANON_KEY = env("SUPABASE_ANON_KEY")
const SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY")
const WEBHOOK_SECRET = env("RAZORPAY_WEBHOOK_SECRET")
const RESEND_API_KEY = env("RESEND_API_KEY")
const EMAIL_FROM = resolveFrom(env("DPDP_EMAIL_FROM"))
// Where Razorpay's window runs: a page of the website registered with Razorpay (IT Services by Rajat Agarwal). The same frame Corporate Tambola uses.
const PAY_HOP_URL = env("PAY_HOP_URL") || "https://itservices-rajat-agarwal.pages.dev/payframe/"
// Central payments: the website's key for IT Services' payment service (secret PAY_SERVICE_KEY). It is the only road to Razorpay: unset = online payment is off.
const PAY_SERVICE_KEY = env("PAY_SERVICE_KEY")
const PAY_SERVICE_URL = (env("PAY_SERVICE_URL") || "https://itservices-rajat-agarwal.pages.dev").replace(/\/+$/, "")
const APP_ORIGIN = (env("APP_ORIGIN") || "https://dpdp.veridian-aios.com").replace(/\/+$/, "")
const SENDER_WARNING = foreignSenderWarning(EMAIL_FROM)
if (SENDER_WARNING) console.warn(SENDER_WARNING)

const NOT_ENABLED = "Online payment is not switched on yet"
const MAX_BODY_BYTES = 256 * 1024
const KEY_REJECTED = "dpdp-pay: PAY SERVICE KEY REJECTED by the central payment service (HTTP 401): PAY_SERVICE_KEY is wrong, was rotated, or site veridian-aios.com is not registered there. Online payment is down until it is fixed."

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } })
}

const serviceClient = (): SupabaseClient => createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const callerClient = (authHeader: string): SupabaseClient =>
  createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authHeader } } })

// ---------------------------------------------------------------------
// Ledger C plumbing (the rules are in ledger.ts; this only wires them to Supabase and fetch)
// ---------------------------------------------------------------------
const ledgerDeps = (sb: SupabaseClient): LedgerDeps => ({
  rpc: async (name, args) => {
    const r = await sb.rpc(name, args)
    return { data: r.data, error: r.error ? { message: r.error.message } : null }
  },
  fetchFn: fetch,
  central: PAY_SERVICE_KEY ? { url: PAY_SERVICE_URL, key: PAY_SERVICE_KEY, site: CENTRAL_SITE } : null,
})

/** Runs work after the answer has gone out when the platform allows it (EdgeRuntime.waitUntil); otherwise waits for it. Never throws. */
async function background(work: Promise<unknown>): Promise<void> {
  const safe = work.catch((e) => console.warn(`dpdp-pay: background ledger work failed: ${e instanceof Error ? e.message : String(e)}`))
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime
  if (rt?.waitUntil) rt.waitUntil(safe)
  else await safe
}

/** Ledger C from what the central service answered about a payment (the /verify path). Best effort: the booking never depends on it; the webhook is the backstop. */
async function recordPaymentEntity(pay: unknown): Promise<void> {
  try {
    const status = attemptStatusOfEntity((pay as { status?: unknown } | null)?.status)
    const row = status ? buildAttemptRow(pay, status, Date.now()) : null
    if (!row) return
    const ev: LedgerEvent = { eventKey: null, event: null, attempt: row, refund: null }
    await recordLedgerEvent(ledgerDeps(serviceClient()).rpc, ev)
  } catch (e) {
    console.warn(`dpdp-pay: ledger record from verify failed: ${e instanceof Error ? e.message : String(e)}`)
  }
}

// ---------------------------------------------------------------------
// POST /dpdp-pay -- the owner asks for a payment link
// ---------------------------------------------------------------------
async function createLink(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!PAY_SERVICE_KEY) return json({ error: NOT_ENABLED, code: "not_enabled" }, 503, cors)
  const authHeader = req.headers.get("authorization") ?? ""
  if (!authHeader) return json({ error: "Sign in first" }, 401, cors)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = {}
  }
  const parsed = parseCreateRequest(body)
  if (!parsed.ok) return json({ error: parsed.error }, 400, cors)

  // The K3 box: no ticked box for the CURRENT Terms version, no order. The database refuses the same way (drizzle/0748); this saves the round trip.
  const consent = readTermsConsent(body)
  if (!consent.given) return json(CONSENT_REQUIRED_BODY, 400, cors)

  // Owner check + price + attempt row + the recorded tick, all in the database under the caller's own JWT.
  const { data, error } = await callerClient(authHeader).rpc("dpdp_pay_begin", {
    p_interval: parsed.interval, ...(parsed.orgId ? { p_org_id: parsed.orgId } : {}), p_terms_version: consent.version, p_terms_accepted: consent.accepted,
  })
  if (error) {
    if ((error as { hint?: string }).hint === CONSENT_REQUIRED_CODE) return json(CONSENT_REQUIRED_BODY, 400, cors)
    const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500
    return json({ error: status === 500 ? "Could not start the payment" : error.message }, status, cors)
  }
  const a = data as { attemptId: string; orgId: string; orgName: string; plan?: string; variation?: string; interval: Interval; amountPaise: number; currency: string; ownerEmail: string | null }
  const plan = a.plan === "institution" ? "institution" : "firm"

  const sb = serviceClient()
  let order: { orderId: string; keyId: string } | null = null
  try {
    const res = await fetch(`${PAY_SERVICE_URL}/api/pay/order`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-site-key": PAY_SERVICE_KEY }, signal: AbortSignal.timeout(6000),
      body: JSON.stringify(buildCentralOrderBody({ attemptId: a.attemptId, orgId: a.orgId, orgName: a.orgName, plan, variation: a.variation, interval: a.interval, amountPaise: a.amountPaise, currency: a.currency, ownerEmail: a.ownerEmail })),
    })
    const payload = await res.json().catch(() => null)
    if (res.ok) order = parseCentralOrder(payload)
    else if (res.status === 401) console.error(KEY_REJECTED) // wrong or revoked PAY_SERVICE_KEY: say so plainly instead of a vague "refused"
    else console.warn(`dpdp-pay: central order refused with HTTP ${res.status}`) // status only: never the body, never a key
  } catch (e) {
    console.warn(`dpdp-pay: central order unreachable: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!order) {
    await sb.rpc("dpdp_pay_attempt_cancel", { p_attempt_id: a.attemptId })
    return json({ error: "Razorpay did not accept the request. Please try again in a few minutes, or write to dpdp@veridian-aios.com and we will help." }, 502, cors)
  }
  const { error: linkErr } = await sb.rpc("dpdp_pay_attempt_order", { p_attempt_id: a.attemptId, p_order_id: order.orderId, p_receipt: receiptFor(a.attemptId) })
  if (linkErr) {
    console.warn(`dpdp-pay: could not store the order for attempt ${a.attemptId}: ${linkErr.message}`)
    return json({ error: "Could not start the payment" }, 500, cors)
  }
  return json({
    ok: true, hop: PAY_HOP_URL, attemptId: a.attemptId, txnId: txnIdOf(a.attemptId), amountPaise: a.amountPaise, currency: a.currency,
    razorpay: buildCheckoutOptions({ keyId: order.keyId, orderId: order.orderId, amountPaise: a.amountPaise, currency: a.currency, orgName: a.orgName, plan, variation: a.variation, interval: a.interval, ownerEmail: a.ownerEmail }),
  }, 200, cors)
}

// ---------------------------------------------------------------------
// POST /dpdp-pay/verify -- the browser reports Razorpay's signed result; the central service checks it and asks Razorpay
// ---------------------------------------------------------------------
async function verify(req: Request, cors: Record<string, string>): Promise<Response> {
  const oneMessage = asksForOneMessage(await req.clone().text())
  const res = await verifyAnswer(req, cors)
  if (!oneMessage || res.ok) return res
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return json({ ...body, error: PAYMENT_UNCONFIRMED }, res.status, cors)
}

async function verifyAnswer(req: Request, cors: Record<string, string>): Promise<Response> {
  if (!PAY_SERVICE_KEY) return json({ error: NOT_ENABLED, code: "not_enabled" }, 503, cors)
  const raw = await req.text()
  if (raw.length > 4096) return json({ error: "Request too large" }, 413, cors)
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    body = null
  }
  const v = parseVerifyRequest(body)
  if (!v.ok) return json({ error: "We could not match this payment." }, 400, cors)
  // The central service (IT Services by Rajat Agarwal) checks Razorpay's signature, asks Razorpay what really happened, captures an authorized payment and records it
  // in its one ledger; the browser's word is never enough. We then book what IT answered, against OUR attempt (found by the order id; its amount and currency must equal what we asked for).
  let res: Response
  try {
    res = await fetch(`${PAY_SERVICE_URL}/api/pay/verify`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-site-key": PAY_SERVICE_KEY }, signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ site: CENTRAL_SITE, razorpay_order_id: v.orderId, razorpay_payment_id: v.paymentId, razorpay_signature: v.signature }),
    })
  } catch {
    return json({ error: "We could not reach the payment service to confirm. Your payment is safe; check again in a minute." }, 502, cors)
  }
  const answer: unknown = await res.json().catch(() => null)
  if (res.status === 400) return json({ error: "The payment could not be verified. If money was taken, write to us with your payment ID." }, 400, cors)
  if (res.status === 404 || res.status === 409) return json({ error: "The payment details did not match the order." }, 400, cors)
  if (!res.ok) {
    if (res.status === 401) console.error(KEY_REJECTED)
    else console.warn(`dpdp-pay: central verify answered HTTP ${res.status}`) // status only
    return json({ error: "We could not reach the payment service to confirm. Your payment is safe; check again in a minute." }, 502, cors)
  }
  const outcome = capturedFromCentral(answer, v.orderId)
  if (outcome.kind === "mismatch") return json({ error: "The payment details did not match the order." }, 400, cors)
  await recordPaymentEntity(entityFromCentral(answer)) // ledger C: this attempt, whatever its outcome (captured, authorized or failed)
  if (outcome.kind === "pending") return json({ confirming: true }, 202, cors)
  if (outcome.kind === "failed") return json({ error: `The payment is ${outcome.status}. Nothing was charged to your order.` }, 402, cors)

  const r = await recordCaptured(outcome.payment)
  if (r.status < 300) await background(ledgerTick(ledgerDeps(serviceClient())))
  return json(r.body, r.status, cors)
}

// ---------------------------------------------------------------------
// POST /dpdp-pay/webhook -- Razorpay tells us a payment was captured
// ---------------------------------------------------------------------
async function webhook(req: Request): Promise<Response> {
  if (!WEBHOOK_SECRET) return json({ error: NOT_ENABLED, code: "not_enabled" }, 503)
  const declared = Number(req.headers.get("content-length") ?? "0")
  if (declared > MAX_BODY_BYTES) return json({ error: "Body too large" }, 413)
  const raw = await req.text() // the RAW text: the signature covers these exact bytes
  if (raw.length > MAX_BODY_BYTES) return json({ error: "Body too large" }, 413)

  if (!(await verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), WEBHOOK_SECRET))) return json({ error: "Invalid signature" }, 401)

  // Ledger C first look: a delivery Razorpay repeats (same x-razorpay-event-id, or the same derived key) is answered and ignored. It is marked as seen only AFTER everything
  // below succeeded, so a delivery that failed half way is processed again on Razorpay's retry.
  // The Razorpay account is shared by every product: a payment of another website (a game) is acknowledged and left alone, so it is neither retried nor mixed into DPDP's ledger.
  if (isOtherSiteEvent(raw)) return json({ ok: true, recorded: false, outcome: "other_site" })
  const eventId = req.headers.get("x-razorpay-event-id")
  const ledger = parseLedgerEvent(raw, eventId, Date.now())
  const sb = serviceClient()
  if (ledger.eventKey) {
    const seen = await sb.rpc("dpdp_ledger_event_seen", { p_event_id: ledger.eventKey })
    if (!seen.error && seen.data === true) return json({ ok: true, recorded: false, outcome: "duplicate" })
  }

  const parsed = parseWebhookEvent(raw, eventId)
  if (parsed.kind === "invalid") return json({ error: "Unreadable event", reason: parsed.reason }, 400)

  // The booking path, exactly as before: only a captured payment books money. Every other validly signed event is acknowledged.
  const r = parsed.kind === "payment" ? await recordCaptured(parsed.payment, "webhook") : { status: 200, body: { ok: true, ignored: parsed.reason } as Record<string, unknown> }
  if (r.status >= 500) return json(r.body, r.status)

  // Ledger C: the attempt (authorized / captured / failed) or refund this message is about. A database fault answers 500 so Razorpay retries.
  try {
    await recordLedgerEvent(ledgerDeps(sb).rpc, ledger)
    if (ledger.eventKey) await sb.rpc("dpdp_ledger_mark_event", { p_event_id: ledger.eventKey, p_event: ledger.event })
  } catch (e) {
    console.warn(`dpdp-pay: ledger C could not record event ${ledger.event ?? "?"}: ${e instanceof Error ? e.message : String(e)}`)
    return json({ error: "Temporary problem, please retry" }, 500)
  }
  if (ledger.attempt || ledger.refund) await background(ledgerTick(ledgerDeps(sb)))
  return json(r.body, r.status)
}

/** Books one captured payment against its attempt (shared by the webhook and /verify; idempotent per Razorpay payment id). */
async function recordCaptured(p: CapturedPayment, via: "verify" | "webhook" = "verify"): Promise<{ status: number; body: Record<string, unknown> }> {
  const sb = serviceClient()
  const { data: found, error: findErr } = await sb.rpc("dpdp_pay_attempt_lookup", {
    p_payment_link_id: p.paymentLinkId, p_order_id: p.orderId, p_reference_id: p.referenceId ?? p.notes.attemptId,
  })
  if (findErr) {
    console.warn(`dpdp-pay: attempt lookup failed: ${findErr.message}`)
    return { status: 500, body: { error: "Temporary problem, please retry" } } // Razorpay retries a non-2xx
  }
  const decision = decideWebhook(p, (found as AttemptFacts | null) ?? null)

  if (decision.action !== "record") {
    // Refusals and replays are logged (best effort) so the Owner can see money that arrived but was not booked.
    const outcome = decision.action === "duplicate" ? "duplicate" : decision.reason
    await sb.rpc("dpdp_pay_log_event", {
      p_event_id: p.eventId, p_event_type: p.eventType, p_payment_id: p.paymentId, p_attempt_id: (found as AttemptFacts | null)?.id ?? null, p_outcome: outcome,
    })
    const status = via === "webhook" ? webhookStatusFor(decision) : httpStatusFor(decision)
    return { status, body: decision.action === "reject" && status >= 400 ? { error: "Payment not recorded", reason: decision.reason } : { ok: true, recorded: false, outcome } }
  }

  const { data: done, error: confirmErr } = await sb.rpc("dpdp_pay_confirm", {
    p_event_id: p.eventId, p_event_type: p.eventType, p_payment_id: p.paymentId, p_payment_link_id: p.paymentLinkId, p_order_id: p.orderId,
    p_reference_id: p.referenceId ?? p.notes.attemptId, p_amount_paise: p.amountPaise, p_currency: p.currency, p_method: p.method,
  })
  if (confirmErr) {
    console.warn(`dpdp-pay: recording payment ${p.paymentId} failed: ${confirmErr.message}`)
    return { status: 500, body: { error: "Temporary problem, please retry" } }
  }
  const r = done as { ok: boolean; duplicate?: boolean; reason?: string; paymentId?: string }
  if (!r.ok) return { status: 400, body: { error: "Payment not recorded", reason: r.reason ?? "refused" } }
  if (r.duplicate || !r.paymentId) return { status: 200, body: { ok: true, recorded: false, outcome: "duplicate" } }

  await sendReceipt(sb, r.paymentId, p.paymentId)
  return { status: 200, body: { ok: true, recorded: true } }
}

/** Receipt for a payment just recorded. Best effort: it can never turn a recorded payment into a failed webhook. Idempotent per payment (same key dpdp-invoice-email uses). */
async function sendReceipt(sb: SupabaseClient, paymentId: string, razorpayPaymentId: string): Promise<void> {
  try {
    const { data: details } = await sb.rpc("dpdp_timer_invoice_details", { p_payment_id: paymentId })
    const d = details as {
      orgId: string; orgName: string; plan: "firm" | "institution"; interval: Interval; amountPaise: number; periodStart: string; confirmedAt: string
      ownerMembershipId: string | null; ownerIdentityId: string | null; ownerEmail: string | null
    } | null
    if (!d || !d.ownerEmail || !d.ownerMembershipId || !d.ownerIdentityId || !isDeliverableAddress(d.ownerEmail)) return
    const rendered = renderReceipt({ ...d, razorpayPaymentId })
    const out = buildOutbound("invoice", rendered.subject, { from: EMAIL_FROM })
    const dryRun = !RESEND_API_KEY
    const { data: rec, error: recErr } = await sb.rpc("dpdp_timer_record_email_send", {
      p_org_id: d.orgId, p_membership_id: d.ownerMembershipId, p_identity_id: d.ownerIdentityId, p_obligation_ids: [],
      p_kind: "invoice", p_period_key: paymentId, p_to_email: d.ownerEmail, p_subject: out.subject, p_status: dryRun ? "dry_run" : "queued", // metadata only here; dpdp-invoice-email and the Monday mail also pass p_body_text, which is stored
    })
    if (recErr) return
    const row = rec as { id: string | null; duplicate?: boolean } | null
    if (dryRun || !row?.id || row.duplicate) return
    try {
      const messageId = await sendViaResend(RESEND_API_KEY, d.ownerEmail, out, rendered)
      await logOutbound(sb, { ref: out.ref, cls: "invoice", to: d.ownerEmail, subject: out.subject, providerMessageId: messageId || null, membershipId: d.ownerMembershipId, orgId: d.orgId })
      await sb.rpc("dpdp_timer_mark_email_send_result", { p_id: row.id, p_status: "sent", p_resend_message_id: messageId })
    } catch (e) {
      await sb.rpc("dpdp_timer_mark_email_send_result", { p_id: row.id, p_status: "failed", p_error: e instanceof Error ? e.message : String(e) })
    }
  } catch (e) {
    console.warn(`dpdp-pay: receipt for ${paymentId} failed: ${e instanceof Error ? e.message : String(e)}`)
  }
}

// ---------------------------------------------------------------------
// POST /dpdp-pay/ledger -- the platform owner's ledger report
// ---------------------------------------------------------------------
async function ownerLedger(req: Request, cors: Record<string, string>): Promise<Response> {
  const authHeader = req.headers.get("authorization") ?? ""
  if (!authHeader) return json({ error: "Sign in first" }, 401, cors)
  let body: Record<string, unknown> = {}
  try {
    const b = await req.json()
    if (b && typeof b === "object" && !Array.isArray(b)) body = b as Record<string, unknown>
  } catch { /* an empty body means "this month" */ }
  const month = typeof body.month === "string" ? body.month : null
  const { data, error } = await callerClient(authHeader).rpc("dpdp_owner_ledger", { p_month: month })
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500
    return json({ error: status === 500 ? "Could not read the ledger" : error.message }, status, cors)
  }
  if (body.format === "csv") {
    const key = typeof (data as { month?: unknown } | null)?.month === "string" ? String((data as { month: string }).month) : "month"
    return new Response(ledgerCsv(data), { status: 200, headers: { ...cors, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="ledger-c-DPD-${key}.csv"`, "Cache-Control": "no-store" } })
  }
  return json(data, 200, cors)
}

// ---------------------------------------------------------------------
// POST /dpdp-pay/ledger-tick -- the 30-minute cron (same Vault bearer as the other DPDP jobs)
// ---------------------------------------------------------------------
async function tick(req: Request): Promise<Response> {
  const m = /^Bearer\s+(.+)$/i.exec((req.headers.get("authorization") ?? "").trim())
  const presented = m?.[1]?.trim() ?? ""
  if (presented.length < 24 || !SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ error: "Unauthorized" }, 401)
  const sb = serviceClient()
  const ok = await sb.rpc("dpdp_timer_check_bearer", { p_bearer: presented })
  if (ok.error || ok.data !== true) return json({ error: "Unauthorized" }, 401)
  let force = false
  try { force = ((await req.json()) as { force?: unknown } | null)?.force === true } catch { /* no body */ }
  return json({ ok: true, ...(await ledgerTick(ledgerDeps(sb), force)) })
}

Deno.serve(async (req: Request) => {
  const cors = corsHeadersFor(req.headers.get("origin"), [APP_ORIGIN, "https://app.veridian-aios.com", "https://dpdp.veridian-aios.com", "https://veridian-aios.com"])
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })
  if (req.method !== "POST") return json({ error: "POST only" }, 405, cors)
  const path = new URL(req.url).pathname.replace(/\/+$/, "")
  if (path.endsWith("/webhook")) return await webhook(req)
  if (path.endsWith("/verify")) return await verify(req, cors)
  if (path.endsWith("/ledger-tick")) return await tick(req)
  if (path.endsWith("/ledger")) return await ownerLedger(req, cors)
  return await createLink(req, cors)
})
