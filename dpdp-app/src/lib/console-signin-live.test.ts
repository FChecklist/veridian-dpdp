// Sign-in live route dependencies (P07 live wiring). Tests first. Everything is fake: no database, no network.
import { describe, expect, test } from "bun:test"
import { liveRouteDepsFromEnv, LIVE_DB_ENV, LIVE_HASH_SECRET_ENV } from "./console-signin-live"
import type { PgLike } from "./console-signin-pg"

const SECRET = "a-long-server-secret-for-tests"
const registered = new Set(["owner@example.com"])
const approved = { DPDP_SIGNIN_WORDING_APPROVED: "1", DPDP_SIGNIN_MAIL_KEY: "k-test", DPDP_SIGNIN_MAIL_FROM: "sender@example.com", DPDP_SIGNIN_LINK_BASE: "https://dpdp.example.com" }
const base = { [LIVE_DB_ENV]: "postgres://user:pw@host:5432/db", [LIVE_HASH_SECRET_ENV]: SECRET, ...approved }

function recordingPg(seen: Array<{ text: string; params: unknown[] }>): PgLike {
  const make = (): PgLike => ({
    // count queries answer zero rows in the window, so the claim and the link-request reads see room under the limits
    unsafe: async (text, params) => {
      seen.push({ text, params: params ?? [] })
      if (text.includes("pg_roles")) return [{ rolbypassrls: true }]
      return text.includes("count(*)") ? [{ n: 0 }] : []
    },
    begin: async (fn) => fn(make()),
  })
  return make()
}
function fakeFetch() {
  const calls: string[] = []
  const f = (async (url: string) => { calls.push(url); return new Response("", { status: 200 }) }) as unknown as typeof fetch
  return { f, calls }
}
async function plainSha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
}
const SUBJECT = "[[signin.subject]]"
const BODY = "[[signin.body]]"

describe("fails closed", () => {
  test("no connection string, or an empty one: null", () => {
    const pgFactory = () => recordingPg([])
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_DB_ENV]: undefined }, pgFactory, subject: SUBJECT, body: BODY, registered })).toBeNull()
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_DB_ENV]: "" }, pgFactory, subject: SUBJECT, body: BODY, registered })).toBeNull()
  })
  test("no hash secret, or a short one: null (a plain hash is never used)", () => {
    const pgFactory = () => recordingPg([])
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_HASH_SECRET_ENV]: undefined }, pgFactory, subject: SUBJECT, body: BODY, registered })).toBeNull()
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_HASH_SECRET_ENV]: "short" }, pgFactory, subject: SUBJECT, body: BODY, registered })).toBeNull()
  })
  test("no driver instance: null", () => {
    expect(liveRouteDepsFromEnv({ env: base, subject: SUBJECT, body: BODY, registered })).toBeNull()
  })
  test("a driver factory that throws: null (its message, which may hold the URL, is not used)", () => {
    const pgFactory = () => { throw new Error("cannot connect to postgres://user:pw@host") }
    expect(liveRouteDepsFromEnv({ env: base, pgFactory, subject: SUBJECT, body: BODY, registered })).toBeNull()
  })
  test("wording not approved: null, even with everything else supplied (the send cannot be injected around the approval)", () => {
    const pgFactory = () => recordingPg([])
    expect(liveRouteDepsFromEnv({ env: { ...base, DPDP_SIGNIN_WORDING_APPROVED: undefined }, pgFactory, subject: SUBJECT, body: BODY, registered })).toBeNull()
  })
  test("no subject or no body: null", () => {
    const pgFactory = () => recordingPg([])
    expect(liveRouteDepsFromEnv({ env: base, pgFactory, subject: "", body: BODY, registered })).toBeNull()
    expect(liveRouteDepsFromEnv({ env: base, pgFactory, subject: SUBJECT, body: "  ", registered })).toBeNull()
  })
})

describe("when everything is supplied", () => {
  test("the IP and global counts go through ONE atomic claim statement", async () => {
    const seen: Array<{ text: string; params: unknown[] }> = []
    const deps = liveRouteDepsFromEnv({ env: base, pgFactory: () => recordingPg(seen), subject: SUBJECT, body: BODY, registered, now: () => 10_000_000 })!
    expect(deps).not.toBeNull()
    expect(await deps.claimGuard("1.2.3.4", 10_000_000)).toEqual({ ok: true })
    expect(seen.some((s) => s.text.includes("pg_advisory_xact_lock"))).toBe(true)
    expect(seen.some((s) => s.text.startsWith("INSERT INTO console_signin_requests"))).toBe(true)
  })
  test("the raw IP and a plain SHA-256 of it never reach the database (the key is HMAC under the secret)", async () => {
    const seen: Array<{ text: string; params: unknown[] }> = []
    const deps = liveRouteDepsFromEnv({ env: base, pgFactory: () => recordingPg(seen), subject: SUBJECT, body: BODY, registered, now: () => 10_000_000 })!
    await deps.claimGuard("1.2.3.4", 10_000_000)
    const everything = JSON.stringify(seen)
    expect(everything).not.toContain("1.2.3.4")
    expect(everything).not.toContain(await plainSha256Hex("1.2.3.4"))
  })
  test("the approved sender is the one used for a registered request (no other send path)", async () => {
    const seen: Array<{ text: string; params: unknown[] }> = []
    const { f, calls } = fakeFetch()
    const deps = liveRouteDepsFromEnv({ env: base, pgFactory: () => recordingPg(seen), fetchImpl: f, subject: SUBJECT, body: BODY, registered, now: () => 10_000_000 })!
    const r = await deps.requestLink("owner@example.com")
    expect(r).toEqual({ ok: true })
    expect(calls).toEqual(["https://api.resend.com/emails"])
  })
  test("the registered set passed in is the one the route uses", () => {
    const deps = liveRouteDepsFromEnv({ env: base, pgFactory: () => recordingPg([]), subject: SUBJECT, body: BODY, registered })!
    expect(deps.registered).toBe(registered)
  })
})

describe("database role (fail closed without RLS bypass)", () => {
  test("a role that is subject to row level security is refused: the claim throws and nothing is recorded", async () => {
    const seen: Array<{ text: string; params: unknown[] }> = []
    const pg: PgLike = {
      unsafe: async (text, params) => {
        seen.push({ text, params: params ?? [] })
        if (text.includes("pg_roles")) return [{ rolbypassrls: false }]
        return []
      },
      begin: async (fn) => fn(pg),
    }
    const deps = liveRouteDepsFromEnv({ env: base, pgFactory: () => pg, subject: SUBJECT, body: BODY, registered, now: () => 10_000_000 })!
    await expect(deps.claimGuard("1.2.3.4", 10_000_000)).rejects.toThrow("BYPASSRLS")
    expect(seen.some((s) => s.text.startsWith("INSERT"))).toBe(false)
  })
  test("the role check runs once and a bypass role passes", async () => {
    const seen: Array<{ text: string; params: unknown[] }> = []
    const deps = liveRouteDepsFromEnv({ env: base, pgFactory: () => recordingPg(seen), subject: SUBJECT, body: BODY, registered, now: () => 10_000_000 })!
    await deps.claimGuard("1.2.3.4", 10_000_000)
    await deps.claimGuard("5.6.7.8", 10_000_000)
    expect(seen.filter((s) => s.text.includes("pg_roles")).length).toBe(1)
  })
})
