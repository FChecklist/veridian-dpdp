// Sign-in LIVE route dependencies (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINLIVE. Date: 2026-12-13.
// Plain English: assembles the route's dependencies from the store, the real hash and randomness, the mail sender and the
// recipient list. It FAILS CLOSED: without the database connection string, without a driver instance, or without the mail
// sender, it returns null, and the route answers 503. Nothing here is switched on by itself: the flag in
// console-signin-route.ts stays false until the coordinator gates the wiring.
// The connection string is read by name only (DPDP_SIGNIN_DB_URL) and never logged.
import { GUARD_WINDOW_MS } from "./console-guards"
import { LINK_REQUEST_LIMIT, LINK_REQUEST_WINDOW_MS } from "./console-auth"
import type { RouteDeps } from "./console-signin-route"
import { consumeSignInLink, requestSignInLink, type ServiceDeps, type SigninStore } from "./console-signin-service"
import { createSigninStore } from "./console-signin-store"
import { sqlClientFromPg, type PgLike } from "./console-signin-pg"
import { randomId, randomToken, sha256Hex } from "./console-signin-crypto"

export const LIVE_DB_ENV = "DPDP_SIGNIN_DB_URL"

export type LiveInput = {
  store: SigninStore
  now: () => number
  send: (to: string, token: string) => Promise<void>
  registered: ReadonlySet<string>
}

/** The route's dependencies, built on a store. Every failure is answered by the route as a neutral 503 or 400. */
export function buildRouteDeps(i: LiveInput): RouteDeps {
  const { store, now, send, registered } = i
  const svc = (): ServiceDeps => ({ store, now, hash: sha256Hex, newToken: randomToken, newId: randomId, send })
  // The IP is hashed before it becomes a key, so the table never holds a raw address.
  const ipKey = async (ip: string) => `ip:${await sha256Hex(ip)}`
  return {
    now,
    registered,
    ipRequestTimes: async (ip) => store.listRequestTimes(await ipKey(ip), now() - GUARD_WINDOW_MS),
    allRequestTimes: () => store.listRequestTimes("all", now() - GUARD_WINDOW_MS),
    recordRequest: async (ip, at) => {
      await store.insertRequestTime(await ipKey(ip), at)
      await store.insertRequestTime("all", at)
    },
    requestLink: (address) => requestSignInLink(svc(), address),
    useLink: (token) => consumeSignInLink(svc(), token),
  }
}

/**
 * Returns the live dependencies, or null (fail closed). Null when: the connection string is missing, no driver instance
 * is supplied, or no mail sender is supplied.
 */
export function liveRouteDepsFromEnv(input: {
  env: Record<string, unknown>
  pgFactory?: (url: string) => PgLike
  send?: (to: string, token: string) => Promise<void>
  registered: ReadonlySet<string>
  now?: () => number
}): RouteDeps | null {
  const url = input.env[LIVE_DB_ENV]
  if (typeof url !== "string" || url.length === 0) return null
  if (!input.pgFactory || !input.send) return null
  const now = input.now ?? (() => Date.now())
  const sql = sqlClientFromPg(input.pgFactory(url))
  const store = createSigninStore(sql, { requestLimit: LINK_REQUEST_LIMIT, requestWindowMs: LINK_REQUEST_WINDOW_MS, now })
  return buildRouteDeps({ store, now, send: input.send, registered: input.registered })
}
