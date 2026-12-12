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
  if (link.used) return { ok: false, reason: "already_used" }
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

// Failed sign-in rules: after too many failures in the window, the address is locked
// for 15 minutes from the newest failure. A new failure during the lock extends it.
export const SIGNIN_FAILURE_LIMIT = 5
export const SIGNIN_LOCK_MS = 15 * 60 * 1000
const SIGNIN_FAILURE_WINDOW_MS = 15 * 60 * 1000

/**
 * Is this address locked out now, given its failed sign-in times?
 * A lock starts at the failure that makes the count reach the limit inside one 15-minute
 * window. It lasts 15 minutes from that failure, so it does not end early when old failures
 * age out. A later burst of failures starts a new lock.
 */
export function checkSignInFailures(failureTimesMs: number[], nowMs: number): Decision {
  if (!isTime(nowMs)) return { ok: false, reason: "bad_time" }
  const sorted = failureTimesMs.filter(isTime).slice().sort((a, b) => a - b)
  let lockStart: number | null = null
  for (let i = SIGNIN_FAILURE_LIMIT - 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - SIGNIN_FAILURE_LIMIT + 1] <= SIGNIN_FAILURE_WINDOW_MS) lockStart = sorted[i]
  }
  if (lockStart !== null && nowMs < lockStart + SIGNIN_LOCK_MS) return { ok: false, reason: "locked" }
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
