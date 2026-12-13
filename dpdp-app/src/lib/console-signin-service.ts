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
  LINK_TTL_MS,
} from "./console-auth"

// Plain-English address rules (audit A on 44bc197): ASCII allowlist only. One address, one "@",
// a local part of letters, digits and . _ + - (no leading "+", no leading or trailing ".",
// no "..", at most 64 characters), and a domain of dotted labels ending in a letter TLD of two or more.
// Anything else (spaces, tabs, line breaks, commas, invisible or look-alike characters, IP literals) is refused.
export const MAX_ADDRESS_LENGTH = 254
const LOCAL_PART = /^[A-Za-z0-9_+-][A-Za-z0-9_+.-]{0,63}$/
const DOMAIN = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/
export function isPlausibleAddress(address: unknown): address is string {
  if (typeof address !== "string") return false
  if (address.length === 0 || address.length > MAX_ADDRESS_LENGTH) return false
  const parts = address.split("@")
  if (parts.length !== 2) return false
  const [local, domain] = parts
  if (local.startsWith("+") || local.endsWith(".") || local.includes("..")) return false
  return LOCAL_PART.test(local) && DOMAIN.test(domain)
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
  /** ATOMIC per-key claim: counts the key's requests in the window and records one only when there is room. */
  claimKeySlot(key: string, atMs: number, limit: number, windowMs: number): Promise<{ ok: true } | { ok: false; reason: string }>
  recordFailure(key: string, at: number): Promise<void>
  insertLink(link: LinkRecord): Promise<void>
  findLink(tokenHash: string): Promise<LinkRecord | null>
  /**
   * ATOMIC rate-limit step: records a link request only if fewer than LINK_REQUEST_LIMIT requests for
   * this key are inside LINK_REQUEST_WINDOW_MS. Returns true if recorded. The database version MUST be
   * one atomic count-and-record per key (a per-key lock or advisory lock, or a counter row updated with a
   * conditional update). A plain INSERT that checks a count is NOT enough under READ COMMITTED.
   * The in-memory test store is atomic only inside one process. See projects/P07/NEXT_ACTIONS.md.
   */
  claimRequestSlot(key: string, at: number): Promise<boolean>
  /** ATOMIC single use: marks the link used only if it was unused; returns it only to the caller that did it. */
  markUsedIfUnused(tokenHash: string, notBeforeMs?: number): Promise<LinkRecord | null> // notBeforeMs: oldest issue time still inside the link lifetime; the database store applies it in the same UPDATE
  audit_event(e: AuditEvent): Promise<void>
}

export interface ServiceDeps {
  store: SigninStore
  now: () => number
  /** One-way KEYED hash (HMAC-SHA-256 under the server secret in production; a plain hash is never used). Used for stored token hashes and for audit actors. */
  hash: (s: string) => string | Promise<string>
  /** A fresh, unguessable token (CSPRNG in production). */
  newToken: () => string
  newId: () => string
  /** Sends the link to the exact address. The token goes only into this call, never to a log. */
  send: (to: string, token: string) => Promise<void>
  /**
   * The service-wide send ceiling, asked AFTER this address's own limit has passed and BEFORE anything is stored or sent.
   * A refusal sends nothing. Optional: absent in the in-memory tests.
   */
  allowSend?: () => Promise<boolean>
  /**
   * Refusal audit rows, capped per day by the host. When the cap is reached the row is NOT written (the refusal itself still
   * happens). Success and send rows are never capped: they are bounded by the number of links.
   */
  allowRefusalAudit?: () => Promise<boolean>
}

export type RequestResult = { ok: true } | { ok: false; reason: string }
export type ConsumeResult = { ok: true; address: string } | { ok: false; reason: string }

const actorOf = async (d: ServiceDeps, key: string): Promise<string> => d.hash(key)

/** Asks for a sign-in link. Refuses if the address is locked or over the request limit. */
export async function requestSignInLink(d: ServiceDeps, address: unknown): Promise<RequestResult> {
  if (!isPlausibleAddress(address)) {
    return { ok: false, reason: "invalid_address" }
  }
  const now = d.now()
  const exact = normaliseAddress(address)
  const key = rateLimitKey(address)
  const actor = await actorOf(d, key)

  // Known minor (docs/KNOWN_ISSUES.md): the failure lock is read here, and the request slot is claimed a
  // moment later, as two steps. Two requests can both pass the lock in the same instant. The rate limit
  // still bounds them, and the lock only grows from failed USES, so this does not undo a lock.
  const lock = checkSignInFailures(await d.store.listFailureTimes(key), now)
  if (!lock.ok) {
    await auditRefusal(d, { kind: "signin_link_refused", actor, at: now })
    return { ok: false, reason: lock.reason }
  }
  const slot = await d.store.claimRequestSlot(key, now)
  if (!slot) {
    await auditRefusal(d, { kind: "signin_link_refused", actor, at: now })
    return { ok: false, reason: "rate_limited" }
  }
  // The service-wide ceiling is asked only now, after this address's own limit has passed, so a refused address never
  // uses a global slot. A refusal here sends nothing (the caller answers neutrally).
  if (d.allowSend && !(await d.allowSend())) {
    await auditRefusal(d, { kind: "signin_link_refused", actor, at: now })
    return { ok: false, reason: "global_rate_limited" }
  }

  const token = d.newToken()
  await d.store.insertLink({
    id: d.newId(),
    addressKey: key,
    exactAddress: exact,
    tokenHash: await d.hash(token),
    issuedAt: now,
    used: false,
  })
  // A failed send is never silent: it is audited as its own kind and the caller gets a reason.
  // The token was never delivered, so the stored link is harmless: nobody holds it and it expires.
  try {
    await d.send(exact, token)
  } catch {
    await d.store.audit_event({ kind: "signin_link_failed", actor, at: now })
    return { ok: false, reason: "send_failed" }
  }
  await d.store.audit_event({ kind: "signin_link_sent", actor, at: now })
  return { ok: true }
}

/**
 * Writes a refusal audit row unless the host's daily cap is used up. Plain English: a flood of bad links must not fill the
 * audit table without limit (SW-2). The refusal itself is never skipped; only its audit row can be.
 */
async function auditRefusal(d: ServiceDeps, e: AuditEvent): Promise<void> {
  if (d.allowRefusalAudit && !(await d.allowRefusalAudit())) return
  await d.store.audit_event(e)
}

/** Uses a sign-in link. Every refusal of a known link counts as a failure for that address. */
export async function consumeSignInLink(d: ServiceDeps, token: unknown): Promise<ConsumeResult> {
  const now = d.now()
  if (typeof token !== "string" || token.length === 0 || token.length > 512) {
    await auditRefusal(d, { kind: "signin_unknown_link", actor: await d.hash("unknown-link"), at: now })
    return { ok: false, reason: "unknown" }
  }
  const tokenHash = await d.hash(token)
  const link = await d.store.findLink(tokenHash)
  if (!link) {
    // Unknown tokens are audited with a hashed constant actor (never the token, never "none").
    await auditRefusal(d, { kind: "signin_unknown_link", actor: await d.hash("unknown-link"), at: now })
    return { ok: false, reason: "unknown" }
  }
  const actor = await actorOf(d, link.addressKey)

  const lock = checkSignInFailures(await d.store.listFailureTimes(link.addressKey), now)
  if (!lock.ok) {
    await auditRefusal(d, { kind: "signin_refused", actor, at: now })
    return { ok: false, reason: lock.reason }
  }

  const use = checkLinkUse({ issuedAt: link.issuedAt, used: link.used }, now)
  if (!use.ok) {
    await d.store.recordFailure(link.addressKey, now)
    await auditRefusal(d, { kind: "signin_refused", actor, at: now })
    return use
  }

  // The store applies the link lifetime in the SAME UPDATE (audit A, P07 PR 3), so use and expiry cannot be raced apart.
  const claimed = await d.store.markUsedIfUnused(tokenHash, now - LINK_TTL_MS)
  if (!claimed) {
    // Another caller used this link first (or it was used between the read and the claim).
    await d.store.recordFailure(link.addressKey, now)
    await auditRefusal(d, { kind: "signin_refused", actor, at: now })
    return { ok: false, reason: "already_used" }
  }
  await d.store.audit_event({ kind: "signin_ok", actor, at: now })
  return { ok: true, address: claimed.exactAddress }
}
