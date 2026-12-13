// Console sign-in ROUTE LOGIC (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINROUTE. Date: 2026-12-13.
// Plain English: the rules for the two sign-in requests, with NO on/off switch in this file. The on/off switch lives only in
// console-signin-route.ts, which is the one place the mounting code calls. Tests call these functions directly.
// Request rules, in order: address format; the network address must be a real one (no "unknown" shared bucket); a per-network
// limit that counts EVERY well-formed request, registered or not; then the recipient check. Only a REGISTERED address reaches the
// service-wide send ceiling and a mail, so unknown addresses cannot use the ceiling up and cannot cause mail.
// Use rules, in order: a real network address; a per-network use limit; a token; then the service.
// Every answer after the recipient check is the same neutral body, so the response never says who is registered.
// Responses never contain a token, a raw address or a reason string.
import { isAuthorisedRecipient } from "./console-guards"
import { isPlausibleAddress } from "./console-signin-service"
import { signInRequestView, signInUseView } from "./console-signin-view"

export const SAFE_DEFAULT_MESSAGE = "We could not send a link right now. Please try again later."
export const NEUTRAL_REQUEST_MESSAGE = "If this address can sign in, we have sent a sign-in link. Check your e-mail. The link works once and lasts 15 minutes."
/** Uses allowed per network address in one window. A link is used once, so a normal visitor needs only a few. */
export const USE_IP_LIMIT = 60

export type RouteResult = { status: number; body: { message?: string } }
export type GuardOutcome = { ok: true } | { ok: false; reason: string }

export type RequestDeps = {
  now: () => number
  registered: ReadonlySet<string>
  /** Per-network limit for EVERY well-formed request. Checked and recorded in one atomic step. */
  claimIp: (ip: string, atMs: number) => Promise<GuardOutcome>
  /** Service-wide ceiling, counted for REGISTERED sends only. Checked and recorded in one atomic step. */
  claimSend: (atMs: number) => Promise<GuardOutcome>
  /** Sends the link through the service (requestSignInLink). Only called for registered recipients. */
  requestLink: (address: string) => Promise<{ ok: true } | { ok: false; reason: string }>
  /**
   * Keeps a background task alive after the answer is sent (on Workers: ctx.waitUntil). The mounting code MUST pass it.
   * If it is ever absent, the send is awaited: slower, but no send is dropped.
   */
  background?: (task: Promise<unknown>) => void
}

export type UseDeps = {
  now: () => number
  /** Per-network limit for use requests. Checked and recorded in one atomic step. */
  claimUse: (ip: string, atMs: number) => Promise<GuardOutcome>
  /** Uses a link through the service (consumeSignInLink). */
  useLink: (token: string) => Promise<{ ok: true; address: string } | { ok: false; reason: string }>
}

/** Everything the two routes need. */
export type RouteDeps = RequestDeps & UseDeps

// A missing or placeholder network address must never share one bucket between all visitors: refuse it instead.
const isRealIp = (ip: unknown): ip is string => typeof ip === "string" && ip.trim() !== "" && ip !== "unknown"

const TOO_MANY: RouteResult = { status: 429, body: { message: signInRequestView({ ok: false, reason: "ip_rate_limited" }).message } }
const SAFE: RouteResult = { status: 503, body: { message: SAFE_DEFAULT_MESSAGE } }
const NEUTRAL: RouteResult = { status: 200, body: { message: NEUTRAL_REQUEST_MESSAGE } }

export async function requestCore(d: RequestDeps, input: { ip: string; body: unknown }): Promise<RouteResult> {
  const address = (input.body as { address?: unknown } | null | undefined)?.address
  if (!isPlausibleAddress(address)) {
    return { status: 400, body: { message: signInRequestView({ ok: false, reason: "invalid_address" }).message } }
  }
  if (!isRealIp(input.ip)) return SAFE
  const now = d.now()
  let ipOutcome: GuardOutcome
  try {
    ipOutcome = await d.claimIp(input.ip, now)
  } catch {
    // A store failure happens before the recipient check, so it is the same for every address.
    return SAFE
  }
  if (!ipOutcome.ok) return TOO_MANY

  // Unregistered: the same neutral answer, and nothing is counted against the send ceiling or mailed.
  if (!isAuthorisedRecipient(address, d.registered)) return NEUTRAL

  // Registered: the service-wide ceiling applies to sends only. A refusal or a store error here gives the SAME neutral answer
  // and sends nothing, so the response cannot reveal the ceiling or the registration.
  let sendOutcome: GuardOutcome
  try {
    sendOutcome = await d.claimSend(now)
  } catch {
    console.error("console-signin: send ceiling check errored before a send was confirmed")
    return NEUTRAL
  }
  if (!sendOutcome.ok) return NEUTRAL

  // The answer must not wait for mail, or the timing would reveal who is registered. The send goes to the host's
  // background hook and is never left running unowned. Sync throws are caught by the Promise.resolve wrapper.
  const task = Promise.resolve()
    .then(() => d.requestLink(address))
    .then(
      (r) => {
        // The service has already written the audit line. Here we log only a constant text: never an address or a token.
        if (!r.ok && r.reason === "send_failed") console.error("console-signin: sign-in link send failed (see audit log)")
      },
      // A rejection here is NOT a refused send. It is a store or database error raised before the send was confirmed.
      () => console.error("console-signin: sign-in link request errored before a send was confirmed"),
    )
  if (d.background) d.background(task)
  else await task
  return NEUTRAL
}

export async function consumeLinkCore(d: UseDeps, input: { ip: string; body: unknown }): Promise<RouteResult> {
  if (!isRealIp(input.ip)) return SAFE
  let useOutcome: GuardOutcome
  try {
    useOutcome = await d.claimUse(input.ip, d.now())
  } catch {
    return SAFE
  }
  if (!useOutcome.ok) return TOO_MANY
  const token = (input.body as { token?: unknown } | null | undefined)?.token
  if (typeof token !== "string" || token.length === 0) {
    return { status: 400, body: { message: signInUseView({ ok: false, reason: "unknown" }).message } }
  }
  let result: { ok: true; address: string } | { ok: false; reason: string }
  try {
    result = await d.useLink(token)
  } catch {
    // A failed lookup gives the same neutral message as an unusable link.
    return { status: 400, body: { message: signInUseView({ ok: false, reason: "unknown" }).message } }
  }
  const view = signInUseView(result?.ok === true ? { ok: true, address: result.address } : { ok: false, reason: result?.reason ?? "unknown" })
  // The address is never echoed back.
  return { status: view.accepted ? 200 : 400, body: { message: view.message } }
}
