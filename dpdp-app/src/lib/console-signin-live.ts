// Sign-in LIVE route dependencies (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINLIVE. Date: 2026-12-13.
// Plain English: assembles the route's dependencies from the store, the keyed hash, the mail sender and the recipient list.
// It FAILS CLOSED (returns null, the route answers 503): without the database connection string (DPDP_SIGNIN_DB_URL), without
// a hash secret (DPDP_SIGNIN_HASH_SECRET, at least 16 characters), without a driver instance, or without the approved mail
// sender (it refuses until the wording is approved IN CODE and DPDP_SIGNIN_WORDING_APPROVED = "1"). The send is built HERE from
// the code wording, never injected with text from a caller. Nothing here is switched on by itself: the switch in
// console-signin-route.ts stays false until the coordinator gates the wiring.
// Secrets are read by name only and never logged. A driver factory error is replaced by null (the URL never reaches a log).
import { GUARD_WINDOW_MS, GLOBAL_REQUEST_LIMIT, IP_REQUEST_LIMIT } from "./console-guards"
import { LINK_REQUEST_LIMIT, LINK_REQUEST_WINDOW_MS } from "./console-auth"
import { USE_IP_LIMIT, type RouteDeps } from "./console-signin-route-core"
import { consumeSignInLink, requestSignInLink, type ServiceDeps, type SigninStore } from "./console-signin-service"
import { createSigninStore, type SqlClient } from "./console-signin-store"
import { sqlClientFromPg, type PgLike } from "./console-signin-pg"
import { hmacSha256Hex, randomId, randomToken } from "./console-signin-crypto"
import { makeSigninSender, type SigninMailEnv } from "./console-signin-mail"

export const LIVE_DB_ENV = "DPDP_SIGNIN_DB_URL"
export const LIVE_HASH_SECRET_ENV = "DPDP_SIGNIN_HASH_SECRET"
// One shared key for the service-wide send ceiling. It cannot collide with an address key (addresses contain "@").
const SEND_CEILING_KEY = "send:all"
// Unregistered traffic has its own service-wide ceiling, a separate bucket, so unknown traffic cannot use up the send ceiling.
// It is set to the same 300 per 15 minutes as the send ceiling: the two buckets are separate, the value is a design choice.
const UNREGISTERED_CEILING_KEY = "unreg:all"
export const UNREGISTERED_GLOBAL_LIMIT = 300
// Every use request has a service-wide ceiling too, so rotating addresses cannot drive unbounded writes on the use route.
const USE_CEILING_KEY = "use:all"
export const USE_ALL_LIMIT = 5000
// Refusal audit rows (refused, unknown and locked links) are written at most this many per day (SW-2).
const REFUSAL_AUDIT_KEY = "audit:refusals"
export const REFUSAL_AUDIT_DAILY_LIMIT = 500
const DAY_MS = 24 * 60 * 60 * 1000
// Verified database URLs in this isolate (see the role check cache in liveRouteDepsFromEnv).
const roleVerified = new Set<string>()

/** The route dependencies this module builds. The Pages Function adds `background` per request. */
export type LiveRouteDeps = Omit<RouteDeps, "background">

export type LiveInput = {
  store: SigninStore
  now: () => number
  send: (to: string, token: string) => Promise<void>
  registered: ReadonlySet<string>
  hash: (s: string) => Promise<string>
  /** Throws unless the database role can see every row (bypasses row level security). Checked once before any claim. */
  assertRole: () => Promise<void>
}

/**
 * Checks that the database role bypasses row level security. Anything but a confirmed bypass role is refused: a role that is
 * subject to RLS would read zero rows and the rate limits would silently do nothing.
 */
export function makeAssertRole(sql: SqlClient): () => Promise<void> {
  return async (): Promise<void> => {
    const rows = await sql.query("SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user", [])
    if (!rows[0] || rows[0].rolbypassrls !== true) throw new Error("database role cannot see all rows (BYPASSRLS required)")
  }
}

/** The route's dependencies on a store. Every limit is one atomic claim (no read-then-write gap). */
export function buildRouteDeps(i: LiveInput): LiveRouteDeps {
  const { store, now, send, registered, hash, assertRole } = i
  // The refusal audit cap is one shared daily counter (SW-2); the service skips only the audit row when it is used up.
  const svc = (): ServiceDeps => ({
    store,
    now,
    hash,
    newToken: randomToken,
    newId: randomId,
    send,
    // ensureRole() first, as every store call does (audit W5): the role check cannot be skipped on this path.
    allowRefusalAudit: async () => (await ensureRole(), await store.claimKeySlot(REFUSAL_AUDIT_KEY, now(), REFUSAL_AUDIT_DAILY_LIMIT, DAY_MS)).ok === true,
  })
  // Fail closed: the role is checked once (success is remembered; a failure is retried on the next request).
  let roleOk: Promise<void> | null = null
  const ensureRole = (): Promise<void> => {
    if (!roleOk) roleOk = assertRole().catch((e) => { roleOk = null; throw e })
    return roleOk
  }
  return {
    now,
    registered,
    // Every well-formed request is counted against its network address (the key is a keyed hash, never the raw address).
    claimIp: async (ip, atMs) => {
      await ensureRole()
      return store.claimKeySlot(`req-ip:${await hash(ip)}`, atMs, IP_REQUEST_LIMIT, GUARD_WINDOW_MS)
    },
    // The service-wide ceiling is counted for REGISTERED sends only (the route calls this after the recipient check).
    claimSend: async (atMs) => {
      await ensureRole()
      return store.claimKeySlot(SEND_CEILING_KEY, atMs, GLOBAL_REQUEST_LIMIT, GUARD_WINDOW_MS)
    },
    claimUse: async (ip, atMs) => {
      await ensureRole()
      return store.claimKeySlot(`use-ip:${await hash(ip)}`, atMs, USE_IP_LIMIT, GUARD_WINDOW_MS)
    },
    claimUseAll: async (atMs) => {
      await ensureRole()
      return store.claimKeySlot(USE_CEILING_KEY, atMs, USE_ALL_LIMIT, GUARD_WINDOW_MS)
    },
    claimUnregistered: async (atMs) => {
      await ensureRole()
      return store.claimKeySlot(UNREGISTERED_CEILING_KEY, atMs, UNREGISTERED_GLOBAL_LIMIT, GUARD_WINDOW_MS)
    },
    // allowSend is the service-wide send ceiling; the service asks it only after this address's own limit has passed.
    // ensureRole() first, as every store call does (audit W5).
    requestLink: async (address, allowSend) => {
      await ensureRole()
      return requestSignInLink({ ...svc(), allowSend }, address)
    },
    useLink: async (token) => {
      await ensureRole()
      return consumeSignInLink(svc(), token)
    },
  }
}

export type LiveEnvInput = {
  env: Record<string, unknown>
  pgFactory?: (url: string) => PgLike
  fetchImpl?: typeof fetch
  registered: ReadonlySet<string>
  now?: () => number
}

/** Returns the live dependencies, or null (fail closed). See the header for every refusal. */
export function liveRouteDepsFromEnv(input: LiveEnvInput): LiveRouteDeps | null {
  const url = input.env[LIVE_DB_ENV]
  if (typeof url !== "string" || url.length === 0) return null
  const secret = input.env[LIVE_HASH_SECRET_ENV]
  if (typeof secret !== "string" || secret.length < 16) return null
  if (!input.pgFactory) return null
  let pg: PgLike
  try {
    pg = input.pgFactory(url)
  } catch {
    return null // the driver's own message may contain the URL: it is replaced by null, never logged
  }
  let send: (to: string, token: string) => Promise<void>
  try {
    send = makeSigninSender(input.fetchImpl ?? fetch, input.env as SigninMailEnv)
  } catch {
    return null // not approved in code or not switched on, or not configured: nothing is sent
  }
  const now = input.now ?? (() => Date.now())
  const sql = sqlClientFromPg(pg)
  const store = createSigninStore(sql, { requestLimit: LINK_REQUEST_LIMIT, requestWindowMs: LINK_REQUEST_WINDOW_MS, now })
  // Role check cache (per isolate): only a SUCCESS is remembered, for this database URL. A failure is never cached, so
  // the next request checks again. Trade-off: if the role later loses BYPASSRLS, this isolate keeps accepting until it is
  // recycled (Cloudflare recycles isolates often). Recorded in KNOWN_ISSUES.
  const checkRole = makeAssertRole(sql)
  const assertRole = async (): Promise<void> => {
    if (roleVerified.has(url)) return
    await checkRole()
    roleVerified.add(url)
  }
  return buildRouteDeps({
    store,
    now,
    send,
    registered: input.registered,
    hash: (s) => hmacSha256Hex(secret, s),
    assertRole,
  })
}
