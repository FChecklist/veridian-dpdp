// Console sign-in GUARDS (P07): per-IP and global request limits, and recipient authorisation.
// Design values are PROPOSED for this release (owner delegated recommended options). Plain English:
//  - a single address is limited by console-auth (5 links per 15 minutes);
//  - one network address (IP) may ask for at most IP_REQUEST_LIMIT links per window, so one source
//    cannot mail many different people;
//  - the whole service has a global ceiling per window, so a spray across many addresses stops too;
//  - a link is sent only to a registered console user, EXACT match, default deny.
// Pure rules: the server supplies the times and the registered list. Any bad clock is refused.

export const GUARD_WINDOW_MS = 15 * 60 * 1000
export const IP_REQUEST_LIMIT = 20
export const GLOBAL_REQUEST_LIMIT = 300

export type GuardDecision = { ok: true } | { ok: false; reason: string }

const isTime = (t: unknown): t is number => typeof t === "number" && Number.isFinite(t)

function countInWindow(times: number[], nowMs: number): number {
  return times.filter((t) => isTime(t) && nowMs - t <= GUARD_WINDOW_MS && nowMs >= t - GUARD_WINDOW_MS).length
}

/** Refuses when this network address has used up its requests in the window. */
export function checkIpRequest(ipRequestTimesMs: number[], nowMs: number): GuardDecision {
  if (!isTime(nowMs)) return { ok: false, reason: "bad_time" }
  if (countInWindow(ipRequestTimesMs, nowMs) >= IP_REQUEST_LIMIT) return { ok: false, reason: "ip_rate_limited" }
  return { ok: true }
}

/** Refuses when the whole service has used up its requests in the window. */
export function checkGlobalRequest(allRequestTimesMs: number[], nowMs: number): GuardDecision {
  if (!isTime(nowMs)) return { ok: false, reason: "bad_time" }
  if (countInWindow(allRequestTimesMs, nowMs) >= GLOBAL_REQUEST_LIMIT) return { ok: false, reason: "global_rate_limited" }
  return { ok: true }
}

/** A link may go only to a registered console user. Exact match after trimming and lower-casing. */
export function isAuthorisedRecipient(address: unknown, registered: ReadonlySet<string>): boolean {
  if (typeof address !== "string") return false
  return registered.has(address.trim().toLowerCase())
}
