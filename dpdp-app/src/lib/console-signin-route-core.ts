// Console sign-in ROUTE LOGIC (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINROUTE. Date: 2026-12-13.
// Plain English: the rules for the two sign-in requests, with NO on/off switch in this file. The on/off switch lives only in
// console-signin-route.ts, which is the one place the mounting code calls. Tests call these functions directly.
// Request rules, in order: address format; a real network address (no "unknown" shared bucket); a per-network limit that counts
// EVERY well-formed request, registered or not; then the recipient check. Both kinds of recipient get the SAME answer straight
// away, and the rest of the work (the per-address check, the service-wide ceilings, the mail) runs in the background, so the
// timing does not reveal who is registered.
// A registered address: the per-address limit is checked FIRST; the service-wide send ceiling is claimed only after that passes,
// so refused requests never use a global slot.
// An unregistered address: it is counted against its own global ceiling, so unknown traffic has a bound too, and nothing is mailed.
// Use rules, in order: a real network address; a per-network use limit; the service-wide use ceiling (use:all); a token; then the service.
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
  /** Service-wide ceiling for REGISTERED sends. Claimed only after the per-address check has passed. */
  claimSend: (atMs: number) => Promise<GuardOutcome>
  /** Service-wide ceiling for UNREGISTERED requests, so unknown traffic is bounded too. Its result is never shown. */
  claimUnregistered: (atMs: number) => Promise<GuardOutcome>
  /**
   * Sends the link through the service (requestSignInLink). It runs the per-address check first, then calls allowSend
   * (the service-wide ceiling), and only then sends. Only called for registered recipients.
   */
  requestLink: (address: string, allowSend: () => Promise<boolean>) => Promise<{ ok: true } | { ok: false; reason: string }>
  /**
   * Keeps a background task alive after the answer is sent (on Workers: ctx.waitUntil). The mounting code MUST pass it.
   * If it is ever absent, the work is awaited: slower, but nothing is dropped.
   */
  background?: (task: Promise<unknown>) => void
}

export type UseDeps = {
  now: () => number
  /** Per-network limit for use requests. Checked and recorded in one atomic step. */
  claimUse: (ip: string, atMs: number) => Promise<GuardOutcome>
  /** Service-wide ceiling on all use requests (see USE_ALL_LIMIT in console-signin-live.ts). */
  claimUseAll: (atMs: number) => Promise<GuardOutcome>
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
const BAD_INPUT: RouteResult = { status: 400, body: {} }

/** Turns a ceiling claim into a yes/no; any store error counts as no (nothing is sent). */
async function ceilingAllows(claim: () => Promise<GuardOutcome>): Promise<boolean> {
  try {
    return (await claim()).ok === true
  } catch {
    console.error("console-signin: a service-wide ceiling check errored; nothing was sent")
    return false
  }
}

// ONLY the wrapper handleSignInRequest in console-signin-route.ts may call this. It does NOT check the switch: the wrapper does.
// Nothing else may import it, or the switch is bypassed.
export async function requestCore(d: RequestDeps, input: { ip: string; body: unknown }): Promise<RouteResult> {
  // A missing request object is a bad request: refused with 400 before anything is read or counted.
  if (input === null || input === undefined) return BAD_INPUT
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

  // The answer must not wait for the recipient-specific work, or the timing would reveal who is registered. Both kinds of
  // recipient start their background work at the same point and answer the same way.
  const registered = isAuthorisedRecipient(address, d.registered)
  const task: Promise<unknown> = registered
    ? Promise.resolve()
        // Per-address check first (inside the service); the service-wide ceiling is claimed only after it passes.
        .then(() => d.requestLink(address, () => ceilingAllows(() => d.claimSend(now))))
        .then(
          (r) => {
            // The service has already written the audit line. Here we log only a constant text: never an address or a token.
            if (!r.ok && r.reason === "send_failed") console.error("console-signin: sign-in link send failed (see audit log)")
          },
          // A rejection here is NOT a refused send: it is a store or database error raised before the send was confirmed.
          () => console.error("console-signin: sign-in link request errored before a send was confirmed"),
        )
    : Promise.resolve()
        .then(() => d.claimUnregistered(now))
        .then(
          () => undefined,
          () => console.error("console-signin: unregistered-traffic ceiling errored"),
        )
  if (d.background) d.background(task)
  else await task
  return NEUTRAL
}

// ONLY the wrapper handleSignInUse in console-signin-route.ts may call this. It does NOT check the switch: the wrapper does.
// Nothing else may import it, or the switch is bypassed.
export async function consumeLinkCore(d: UseDeps, input: { ip: string; body: unknown }): Promise<RouteResult> {
  if (input === null || input === undefined) return BAD_INPUT
  if (!isRealIp(input.ip)) return SAFE
  let useOutcome: GuardOutcome
  try {
    useOutcome = await d.claimUse(input.ip, d.now())
  } catch {
    return SAFE
  }
  if (!useOutcome.ok) return TOO_MANY
  // A service-wide ceiling on use requests, so rotating addresses cannot drive unbounded database writes on this route.
  let allOutcome: GuardOutcome
  try {
    allOutcome = await d.claimUseAll(d.now())
  } catch {
    return SAFE
  }
  if (!allOutcome.ok) return TOO_MANY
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
