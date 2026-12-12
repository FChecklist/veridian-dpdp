// Console sign-in GUARDS (P07): per-IP and global request limits, and recipient authorisation.
// Design values are PROPOSED for this release (owner delegated recommended options). Plain English:
//  - a single address is limited by console-auth (5 links per 15 minutes);
//  - one network address (IP) may ask for at most IP_REQUEST_LIMIT links per window, so one source
//    cannot mail many different people;
//  - the whole service has a global ceiling per window, so a spray across many addresses stops too;
//  - a link is sent only to a registered console user, EXACT match, default deny.
// Pure rules: the server supplies the times and the registered list.
// A non-finite clock is refused. A finite but wrong clock fails CLOSED: every request is counted once it
// is within the window, including requests stamped ahead of the clock.
// The caller must pass the FULL list of requests in the window (a truncated list undercounts).

export const GUARD_WINDOW_MS = 15 * 60 * 1000
export const IP_REQUEST_LIMIT = 20
export const GLOBAL_REQUEST_LIMIT = 300
// Printable ASCII with no spaces: the only characters a recipient may contain here.
const ASCII_ADDRESS = /^[!-~]+$/

export type GuardDecision = { ok: true } | { ok: false; reason: string }

const isTime = (t: unknown): t is number => typeof t === "number" && Number.isFinite(t)

function countInWindow(times: number[], nowMs: number): number {
  // Counts every finite time that is not older than the window (future stamps count: fail closed).
  return times.filter((t) => isTime(t) && nowMs - t <= GUARD_WINDOW_MS).length
}

/** Refuses when this network address has used up its requests in the window. */
export function checkIpRequest(ipRequestTimesMs: number[], nowMs: number): GuardDecision {
  if (!Array.isArray(ipRequestTimesMs) || !ipRequestTimesMs.every(isTime)) return { ok: false, reason: "bad_input" }
  if (!isTime(nowMs)) return { ok: false, reason: "bad_time" }
  if (countInWindow(ipRequestTimesMs, nowMs) >= IP_REQUEST_LIMIT) return { ok: false, reason: "ip_rate_limited" }
  return { ok: true }
}

/** Refuses when the whole service has used up its requests in the window. */
export function checkGlobalRequest(allRequestTimesMs: number[], nowMs: number): GuardDecision {
  if (!Array.isArray(allRequestTimesMs) || !allRequestTimesMs.every(isTime)) return { ok: false, reason: "bad_input" }
  if (!isTime(nowMs)) return { ok: false, reason: "bad_time" }
  if (countInWindow(allRequestTimesMs, nowMs) >= GLOBAL_REQUEST_LIMIT) return { ok: false, reason: "global_rate_limited" }
  return { ok: true }
}

/** A link may go only to a registered console user. Exact match after trimming and lower-casing. */
export function isAuthorisedRecipient(address: unknown, registered: ReadonlySet<string>): boolean {
  if (typeof address !== "string" || !(registered instanceof Set)) return false
  // ASCII is checked on the RAW trimmed text, BEFORE lower-casing: lower-casing turns a Kelvin sign into "k",
  // so checking afterwards would let a look-alike through (audits A and B on 3fbf8a2).
  const raw = address.trim()
  if (!ASCII_ADDRESS.test(raw)) return false
  const wanted = raw.toLowerCase()
  for (const entry of registered) {
    if (typeof entry !== "string") continue
    const e = entry.trim()
    if (ASCII_ADDRESS.test(e) && e.toLowerCase() === wanted) return true
  }
  return false
}
