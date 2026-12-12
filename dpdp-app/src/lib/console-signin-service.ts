// Console sign-in SERVER LOGIC (P07 module 1 part 2, DEC-P07-003 and DEC-P07-005).
// Plain English: these functions decide what happens when someone asks for a sign-in link and
// when someone uses one. They talk to storage only through the SigninStore interface, so the same
// code runs in tests (in memory) and on the server (a database). Nothing here writes to a live
// database by itself.
//
// Security rules in this file:
//  - The token is never stored; only its hash is. The token is sent once, to the address typed.
//  - The one-time link goes to the EXACT address typed. The rate limit and lock use the key with
//    the plus-tag removed (rateLimitKey), so aliases cannot dodge them (DEC-P07-005).
//  - Single use is decided by ONE atomic store call (markUsedIfUnused). The database version is
//    UPDATE ... SET used = true WHERE token_hash = $1 AND used = false RETURNING ...
//  - Audit lines carry a kind, a hashed actor and a time. Never the token, never a raw address.
import {
  checkLinkUse,
  checkSignInFailures,
  normaliseAddress,
  rateLimitKey,
} from "./console-auth"

// Plain-English address rules (audit A): one address, one "@", no spaces or control characters
// (no line breaks, so no header injection), no comma (no second recipient), a short length cap.
export const MAX_ADDRESS_LENGTH = 254
// Characters that never belong in an address: whitespace, control characters (code 0 to 31 and 127),
// and a few separators. Checked one character at a time (no control characters inside a regex).
const BAD_SEPARATORS = ",;<>\""
function hasBadCharacter(address: string): boolean {
  for (const ch of address) {
    const code = ch.charCodeAt(0)
    if (code <= 0x1f || code === 0x7f || /\s/.test(ch) || BAD_SEPARATORS.includes(ch)) return true
  }
  return false
}
export function isPlausibleAddress(address: unknown): address is string {
  if (typeof address !== "string") return false
  if (address.length === 0 || address.length > MAX_ADDRESS_LENGTH) return false
  if (hasBadCharacter(address)) return false
  const parts = address.split("@")
  if (parts.length !== 2) return false
  const [local, domain] = parts
  if (local.length === 0 || local.startsWith("+")) return false
  if (domain.length === 0 || !domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) return false
  return true
}

export type LinkRecord = {
  id: string
  addressKey: string // rateLimitKey of the address (plus-tag removed)
  exactAddress: string // where the link was sent (normalised, plus-tag kept)
  tokenHash: string // hash of the token; the token itself is never stored
  issuedAt: number
  used: boolean
}

export type AuditEvent = { kind: string; actor: string; at: number }

export interface SigninStore {
  listFailureTimes(key: string): Promise<number[]>
  recordFailure(key: string, at: number): Promise<void>
  insertLink(link: LinkRecord): Promise<void>
  findLink(tokenHash: string): Promise<LinkRecord | null>
  /**
   * ATOMIC rate-limit step (audit A): records a link request only if fewer than LINK_REQUEST_LIMIT
   * requests for this key are inside the window. Returns true if recorded. In the database this is one
   * statement (an INSERT that checks the count in the same step), so concurrent requests cannot all pass.
   */
  claimRequestSlot(key: string, at: number): Promise<boolean>
  /** ATOMIC single use: marks the link used only if it was unused; returns it only to the caller that did it. */
  markUsedIfUnused(tokenHash: string): Promise<LinkRecord | null>
  audit_event(e: AuditEvent): Promise<void>
}

export interface ServiceDeps {
  store: SigninStore
  now: () => number
  /** One-way hash (SHA-256 in production). Used for stored token hashes and for audit actors. */
  hash: (s: string) => string
  /** A fresh, unguessable token (CSPRNG in production). */
  newToken: () => string
  newId: () => string
  /** Sends the link to the exact address. The token goes only into this call, never to a log. */
  send: (to: string, token: string) => Promise<void>
}

export type RequestResult = { ok: true } | { ok: false; reason: string }
export type ConsumeResult = { ok: true; address: string } | { ok: false; reason: string }

const actorOf = (d: ServiceDeps, key: string) => d.hash(key)

/** Asks for a sign-in link. Refuses if the address is locked or over the request limit. */
export async function requestSignInLink(d: ServiceDeps, address: unknown): Promise<RequestResult> {
  if (!isPlausibleAddress(address)) {
    return { ok: false, reason: "invalid_address" }
  }
  const now = d.now()
  const exact = normaliseAddress(address)
  const key = rateLimitKey(address)
  const actor = actorOf(d, key)

  const lock = checkSignInFailures(await d.store.listFailureTimes(key), now)
  if (!lock.ok) {
    await d.store.audit_event({ kind: "signin_link_refused", actor, at: now })
    return { ok: false, reason: lock.reason }
  }
  const slot = await d.store.claimRequestSlot(key, now)
  if (!slot) {
    await d.store.audit_event({ kind: "signin_link_refused", actor, at: now })
    return { ok: false, reason: "rate_limited" }
  }

  const token = d.newToken()
  await d.store.insertLink({
    id: d.newId(),
    addressKey: key,
    exactAddress: exact,
    tokenHash: d.hash(token),
    issuedAt: now,
    used: false,
  })
  await d.send(exact, token)
  await d.store.audit_event({ kind: "signin_link_sent", actor, at: now })
  return { ok: true }
}

/** Uses a sign-in link. Every refusal of a known link counts as a failure for that address. */
export async function consumeSignInLink(d: ServiceDeps, token: unknown): Promise<ConsumeResult> {
  const now = d.now()
  if (typeof token !== "string" || token.length === 0 || token.length > 512) {
    await d.store.audit_event({ kind: "signin_unknown_link", actor: d.hash("unknown-link"), at: now })
    return { ok: false, reason: "unknown" }
  }
  const tokenHash = d.hash(token)
  const link = await d.store.findLink(tokenHash)
  if (!link) {
    // Unknown tokens are audited with a hashed constant actor (never the token, never "none").
    await d.store.audit_event({ kind: "signin_unknown_link", actor: d.hash("unknown-link"), at: now })
    return { ok: false, reason: "unknown" }
  }
  const actor = actorOf(d, link.addressKey)

  const lock = checkSignInFailures(await d.store.listFailureTimes(link.addressKey), now)
  if (!lock.ok) {
    await d.store.audit_event({ kind: "signin_refused", actor, at: now })
    return { ok: false, reason: lock.reason }
  }

  const use = checkLinkUse({ issuedAt: link.issuedAt, used: link.used }, now)
  if (!use.ok) {
    await d.store.recordFailure(link.addressKey, now)
    await d.store.audit_event({ kind: "signin_refused", actor, at: now })
    return use
  }

  const claimed = await d.store.markUsedIfUnused(tokenHash)
  if (!claimed) {
    // Another caller used this link first (or it was used between the read and the claim).
    await d.store.recordFailure(link.addressKey, now)
    await d.store.audit_event({ kind: "signin_refused", actor, at: now })
    return { ok: false, reason: "already_used" }
  }
  await d.store.audit_event({ kind: "signin_ok", actor, at: now })
  return { ok: true, address: claimed.exactAddress }
}
