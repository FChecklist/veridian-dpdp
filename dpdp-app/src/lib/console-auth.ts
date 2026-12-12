// Console sign-in rules for the DPDP console (P07 module 1, DEC-P07-003).
// Plain English: these are pure rules. They decide; the server applies them.
// The server must call can() on every write and must never trust the browser
// to hide a button. Anything not listed is refused (deny by default).

export const ROLES = ["admin", "officer", "viewer"] as const
export type Role = (typeof ROLES)[number]

export type Action = "read" | "run_work" | "manage_users" | "manage_settings"

// Which roles may do which action. Admin manages users and settings and also runs the work.
// Officer runs the work (requests, consents, notices). Viewer reads only.
const POLICY: Record<Action, readonly Role[]> = {
  read: ["admin", "officer", "viewer"],
  run_work: ["admin", "officer"],
  manage_users: ["admin"],
  manage_settings: ["admin"],
}

/** True only if this role may do this action. Unknown role or action gives false. */
export function can(role: string, action: string): boolean {
  if (!(action in POLICY)) return false
  return (POLICY[action as Action] as readonly string[]).includes(role)
}

// Magic link rules: a link lasts 15 minutes, works once, and each address may ask
// for a limited number of links in a 15 minute window.
export const LINK_TTL_MS = 15 * 60 * 1000
export const LINK_REQUEST_LIMIT = 5
export const LINK_REQUEST_WINDOW_MS = 15 * 60 * 1000

export type LinkState = { issuedAt: number; used: boolean }
export type Decision = { ok: true } | { ok: false; reason: string }

/** Can this magic link be used now? Expired and used links are refused. */
export function checkLinkUse(link: LinkState, nowMs: number): Decision {
  if (link.used) return { ok: false, reason: "already_used" }
  if (nowMs - link.issuedAt > LINK_TTL_MS) return { ok: false, reason: "expired" }
  return { ok: true }
}

/** Can this address ask for another link? Counts earlier requests inside the window. */
export function checkLinkRequest(requestTimesMs: number[], nowMs: number): Decision {
  const recent = requestTimesMs.filter((t) => nowMs - t <= LINK_REQUEST_WINDOW_MS && nowMs >= t)
  if (recent.length >= LINK_REQUEST_LIMIT) return { ok: false, reason: "rate_limited" }
  return { ok: true }
}

// Failed sign-in rules: after too many failures the address is locked for a while.
export const SIGNIN_FAILURE_LIMIT = 5
export const SIGNIN_LOCK_MS = 15 * 60 * 1000
const SIGNIN_FAILURE_WINDOW_MS = 15 * 60 * 1000

/** Is this address locked out now, given its recent failed sign-in times? */
export function checkSignInFailures(failureTimesMs: number[], nowMs: number): Decision {
  const recent = failureTimesMs.filter((t) => nowMs - t <= SIGNIN_FAILURE_WINDOW_MS && nowMs >= t)
  if (recent.length >= SIGNIN_FAILURE_LIMIT) return { ok: false, reason: "locked" }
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
