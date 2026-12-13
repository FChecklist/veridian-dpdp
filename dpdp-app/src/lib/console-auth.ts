// Console sign-in rules for the DPDP console (P07 module 1, DEC-P07-003).
// Plain English: these are pure rules. They decide; the server applies them.
// The server must call can() on every write and must never trust the browser
// to hide a button. Anything not listed is refused (deny by default).

export const ROLES = ["admin", "officer", "viewer"] as const
export type Role = (typeof ROLES)[number]

export type Action = "read" | "run_work" | "manage_users" | "manage_settings"
const ACTIONS: readonly Action[] = ["read", "run_work", "manage_users", "manage_settings"]

// Which roles may do which action. Admin manages users and settings and also runs the work.
// Officer runs the work (requests, consents, notices). Viewer reads only.
const POLICY: Record<Action, readonly Role[]> = {
  read: ["admin", "officer", "viewer"],
  run_work: ["admin", "officer"],
  manage_users: ["admin"],
  manage_settings: ["admin"],
}

/** True only if this role may do this action. Unknown, odd or non-string input gives false. */
export function can(role: unknown, action: unknown): boolean {
  // Check the action against a fixed list, not the object's keys: "constructor" and "__proto__"
  // are inherited keys and must be refused, not thrown on.
  if (typeof action !== "string" || !ACTIONS.includes(action as Action)) return false
  if (typeof role !== "string") return false
  return (POLICY[action as Action] as readonly string[]).includes(role)
}

/** Lower-case and trim an e-mail address so one person gets one rate-limit bucket. */
export function normaliseAddress(address: string): string {
  return address.trim().toLowerCase()
}

/**
 * The key for the RATE LIMIT only (DEC-P07-005): the address with any "+tag" removed from the
 * part before the @, so aliases such as a+1@x and a+2@x cannot dodge the limit.
 * The one-time link is still sent to the exact address typed (normaliseAddress), never to this key.
 */
export function rateLimitKey(address: string): string {
  const a = normaliseAddress(address)
  const at = a.lastIndexOf("@")
  if (at < 0) return a
  const local = a.slice(0, at).split("+")[0]
  return `${local}${a.slice(at)}`
}

// Magic link rules: a link lasts 15 minutes, works once, and each address may ask
// for a limited number of links in a 15 minute window.
// Single use is enforced by the server with an atomic update, for example
// UPDATE ... SET used = true WHERE id = $1 AND used = false RETURNING id.
// This module only decides from the state it is given.
export const LINK_TTL_MS = 15 * 60 * 1000
export const LINK_REQUEST_LIMIT = 5
export const LINK_REQUEST_WINDOW_MS = 15 * 60 * 1000

export type LinkState = { issuedAt: number; used: boolean }
export type Decision = { ok: true } | { ok: false; reason: string }

const isTime = (t: unknown): t is number => typeof t === "number" && Number.isFinite(t)

/** Can this magic link be used now? Expired, used, or badly timed links are refused. */
export function checkLinkUse(link: LinkState, nowMs: number): Decision {
  if (!isTime(nowMs) || !isTime(link.issuedAt)) return { ok: false, reason: "bad_time" }
  if (link.issuedAt > nowMs) return { ok: false, reason: "bad_time" }
  if (link.used !== false) return { ok: false, reason: "already_used" } // refuse anything not explicitly unused
  if (nowMs - link.issuedAt > LINK_TTL_MS) return { ok: false, reason: "expired" }
  return { ok: true }
}

/**
 * Can this address ask for another link? Counts earlier requests inside the window.
 * A request stamped slightly ahead of the clock still counts (clock skew must not help an attacker).
 */
export function checkLinkRequest(requestTimesMs: number[], nowMs: number): Decision {
  if (!isTime(nowMs)) return { ok: false, reason: "bad_time" }
  const recent = requestTimesMs.filter((t) => isTime(t) && nowMs - t <= LINK_REQUEST_WINDOW_MS)
  if (recent.length >= LINK_REQUEST_LIMIT) return { ok: false, reason: "rate_limited" }
  return { ok: true }
}

// Failed sign-in rules (DEC-P07-005): five failures inside one 15-minute window lock the address
// for 15 minutes from the failure that trips it. Failures during the lock are ignored, so an
// attacker cannot extend it. When the lock ends, the counter starts again from zero.
export const SIGNIN_FAILURE_LIMIT = 5
export const SIGNIN_LOCK_MS = 15 * 60 * 1000
const SIGNIN_FAILURE_WINDOW_MS = 15 * 60 * 1000

// Caller note (audit A, 12 Dec): the lock is recomputed from the failure history on every call.
// Keep every failure row: the check reads all of them. The rule that bounds retention: a gap of more than 15 minutes between
// two consecutive failure rows cuts the chain, so rows before the gap cannot affect a decision after it (a window keeps only
// failures within 15 minutes, and a lock ends 15 minutes after its trip).
// Pruning (engineering rule, 13 Dec 2026): rows older than 1 day may be deleted. Deleting them can change a decision only if the
// failures have had no gap longer than 15 minutes from before the 1-day boundary up to the decision time, i.e. a flood that has
// lasted more than a day. KNOWN_ISSUES item 3.
// Do NOT keep only the last N failures
// (a count cap), and do NOT clear the history after a successful sign-in while locked: each of these
// can look like a new burst and end a real lock early. Failures that arrive while locked are ignored here, so storing them
// is harmless.
/** Is this address locked out now, given its failed sign-in times? */
export function checkSignInFailures(failureTimesMs: number[], nowMs: number): Decision {
  if (!isTime(nowMs)) return { ok: false, reason: "bad_time" }
  const sorted = failureTimesMs.filter(isTime).slice().sort((a, b) => a - b)
  let lockedUntil = -Infinity
  let window: number[] = []
  for (const t of sorted) {
    if (t < lockedUntil) continue // during a lock: ignored, so it cannot extend the lock
    window = window.filter((x) => t - x <= SIGNIN_FAILURE_WINDOW_MS)
    window.push(t)
    if (window.length >= SIGNIN_FAILURE_LIMIT) {
      lockedUntil = t + SIGNIN_LOCK_MS // fixed from the tripping failure
      window = [] // counter resets once the lock ends
    }
  }
  if (nowMs < lockedUntil) return { ok: false, reason: "locked" }
  return { ok: true }
}

export type AuditInput = { kind: string; actor: string; at: number }
export type AuditEvent = { kind: string; actor: string; at: number }

/**
 * Builds one audit line. It keeps only kind, actor and time. Anything else
 * passed in (such as a token) is dropped, so a secret never reaches the log.
 */
export function auditEvent(input: AuditInput & Record<string, unknown>): AuditEvent {
  return { kind: String(input.kind), actor: String(input.actor), at: Number(input.at) }
}
