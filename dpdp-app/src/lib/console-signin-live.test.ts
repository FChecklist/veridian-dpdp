// Sign-in live route dependencies (P07 live wiring). Tests first. Everything is fake: no database, no network.
import { describe, expect, test } from "bun:test"
import { liveRouteDepsFromEnv, LIVE_DB_ENV } from "./console-signin-live"
import type { PgLike } from "./console-signin-pg"

const registered = new Set(["owner@example.com"])
function fakePg(seen: string[]): PgLike {
  const make = (): PgLike => ({
    unsafe: async (text) => { seen.push(text); return [] },
    begin: async (fn) => fn(make()),
  })
  return make()
}

describe("fails closed", () => {
  test("no connection string: null", () => {
    expect(liveRouteDepsFromEnv({ env: {}, pgFactory: () => fakePg([]), send: async () => {}, registered })).toBeNull()
    expect(liveRouteDepsFromEnv({ env: { [LIVE_DB_ENV]: "" }, pgFactory: () => fakePg([]), send: async () => {}, registered })).toBeNull()
  })
  test("no driver instance: null", () => {
    expect(liveRouteDepsFromEnv({ env: { [LIVE_DB_ENV]: "postgres://x" }, send: async () => {}, registered })).toBeNull()
  })
  test("no mail sender: null", () => {
    expect(liveRouteDepsFromEnv({ env: { [LIVE_DB_ENV]: "postgres://x" }, pgFactory: () => fakePg([]), registered })).toBeNull()
  })
})

describe("when everything is supplied", () => {
  test("the dependencies are built and the time-window reads go to the database", async () => {
    const seen: string[] = []
    const deps = liveRouteDepsFromEnv({
      env: { [LIVE_DB_ENV]: "postgres://user:secret@host:5432/db" },
      pgFactory: () => fakePg(seen),
      send: async () => {},
      registered,
      now: () => 10_000_000,
    })
    expect(deps).not.toBeNull()
    expect(await deps!.ipRequestTimes("1.2.3.4")).toEqual([])
    expect(await deps!.allRequestTimes()).toEqual([])
    expect(seen.some((s) => s.includes("FROM console_signin_requests") && s.includes("at_ms >= $2"))).toBe(true)
  })
  test("the IP is hashed before it becomes a key (the raw address never reaches the database)", async () => {
    const seen: Array<{ text: string; params: unknown[] }> = []
    const pg: PgLike = {
      unsafe: async (text, params) => { seen.push({ text, params: params ?? [] }); return [] },
      begin: async (fn) => fn(pg),
    }
    const deps = liveRouteDepsFromEnv({ env: { [LIVE_DB_ENV]: "postgres://x" }, pgFactory: () => pg, send: async () => {}, registered, now: () => 10_000_000 })!
    await deps.recordRequest("1.2.3.4", 10_000_000)
    const keys = seen.filter((s) => s.text.startsWith("INSERT")).map((s) => String(s.params[0]))
    expect(keys.some((k) => k.startsWith("ip:") && !k.includes("1.2.3.4"))).toBe(true)
    expect(keys).toContain("all")
  })
  test("the registered set passed in is the one the route uses", async () => {
    const deps = liveRouteDepsFromEnv({ env: { [LIVE_DB_ENV]: "postgres://x" }, pgFactory: () => fakePg([]), send: async () => {}, registered })!
    expect(deps.registered).toBe(registered)
  })
})
