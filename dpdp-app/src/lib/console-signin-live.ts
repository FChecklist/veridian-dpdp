// Sign-in LIVE route dependencies (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINLIVE. Date: 2026-12-13.
// Plain English: assembles the route's dependencies from the store, the keyed hash, the mail sender and the recipient list.
// It FAILS CLOSED (returns null, the route answers 503): without the database connection string (DPDP_SIGNIN_DB_URL), without
// a hash secret (DPDP_SIGNIN_HASH_SECRET), without a driver instance, or without the approved mail sender (the sender refuses
// until DPDP_SIGNIN_WORDING_APPROVED = "1", and needs a subject and body). The send is built HERE, never injected.
// Nothing here is switched on by itself: the flag in console-signin-route.ts stays false until the coordinator gates the wiring.
// Secrets are read by name only and never logged. A driver factory error is replaced by null (the URL never reaches a log).
import { GUARD_WINDOW_MS, GLOBAL_REQUEST_LIMIT, IP_REQUEST_LIMIT } from "./console-guards"
import { LINK_REQUEST_LIMIT, LINK_REQUEST_WINDOW_MS } from "./console-auth"
import type { RouteDeps } from "./console-signin-route"
import { consumeSignInLink, requestSignInLink, type ServiceDeps, type SigninStore } from "./console-signin-service"
import { createSigninStore } from "./console-signin-store"
import { sqlClientFromPg, type PgLike } from "./console-signin-pg"
import { hmacSha256Hex, randomId, randomToken } from "./console-signin-crypto"
import { makeSigninSender, type SigninMailEnv } from "./console-signin-mail"

export const LIVE_DB_ENV = "DPDP_SIGNIN_DB_URL"
export const LIVE_HASH_SECRET_ENV = "DPDP_SIGNIN_HASH_SECRET"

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

/** The route's dependencies on a store. The IP and the global counts are one atomic claim (no read-then-write gap). */
export function buildRouteDeps(i: LiveInput): LiveRouteDeps {
  const { store, now, send, registered, hash, assertRole } = i
  const svc = (): ServiceDeps => ({ store, now, hash, newToken: randomToken, newId: randomId, send })
  // Fail closed: the role is checked once (success is remembered; a failure is retried on the next request).
  let roleOk: Promise<void> | null = null
  const ensureRole = (): Promise<void> => {
    if (!roleOk) roleOk = assertRole().catch((e) => { roleOk = null; throw e })
    return roleOk
  }
  return {
    now,
    registered,
    claimGuard: async (ip, atMs) =>
      (await ensureRole(), store.claimGuardSlots(`ip:${await hash(ip)}`, "all", atMs, {
        ipLimit: IP_REQUEST_LIMIT,
        allLimit: GLOBAL_REQUEST_LIMIT,
        windowMs: GUARD_WINDOW_MS,
      })),
    requestLink: (address) => requestSignInLink(svc(), address),
    useLink: (token) => consumeSignInLink(svc(), token),
  }
}

export type LiveEnvInput = {
  env: Record<string, unknown>
  pgFactory?: (url: string) => PgLike
  fetchImpl?: typeof fetch
  subject?: string // owner-approved wording, passed in by the Pages wiring
  body?: string // owner-approved wording, passed in by the Pages wiring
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
  if (typeof input.subject !== "string" || input.subject.trim() === "" || typeof input.body !== "string" || input.body.trim() === "") return null
  let pg: PgLike
  try {
    pg = input.pgFactory(url)
  } catch {
    return null // the driver's own message may contain the URL: it is replaced by null, never logged
  }
  let send: (to: string, token: string) => Promise<void>
  try {
    send = makeSigninSender(input.fetchImpl ?? fetch, input.env as SigninMailEnv, input.subject, input.body)
  } catch {
    return null // not approved, or not configured: nothing is sent
  }
  const now = input.now ?? (() => Date.now())
  const sql = sqlClientFromPg(pg)
  const store = createSigninStore(sql, { requestLimit: LINK_REQUEST_LIMIT, requestWindowMs: LINK_REQUEST_WINDOW_MS, now })
  const assertRole = async (): Promise<void> => {
    const rows = await sql.query("SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user", [])
    // Anything but a confirmed bypass role is refused: a role that is subject to RLS would read zero rows and the lock would silently do nothing.
    if (!rows[0] || rows[0].rolbypassrls !== true) throw new Error("database role cannot see all rows (BYPASSRLS required)")
  }
  return buildRouteDeps({ store, now, send, registered: input.registered, hash: (s) => hmacSha256Hex(secret, s), assertRole })
}
