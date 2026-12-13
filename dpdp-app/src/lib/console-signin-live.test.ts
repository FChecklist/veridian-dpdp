// Sign-in live route dependencies (P07 live wiring). Tests first. Everything is fake: no database, no network.
// The real wording is NOT approved in code, so the env-level builder returns null; the positive paths are tested through
// buildRouteDeps with a fake send. The SQL in these tests is checked by the fake client's recorded statements, not a real database.
import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { buildRouteDeps, liveRouteDepsFromEnv, LIVE_DB_ENV, LIVE_HASH_SECRET_ENV, makeAssertRole } from "./console-signin-live"
import { createSigninStore } from "./console-signin-store"
import { sqlClientFromPg, type PgLike } from "./console-signin-pg"
import { hmacSha256Hex } from "./console-signin-crypto"
import type { SigninStore } from "./console-signin-service"

const SECRET = "a-long-server-secret-for-tests"
const NOW = 10_000_000
const registered = new Set(["owner@example.com"])
const base = {
  [LIVE_DB_ENV]: "postgres://user:pw@host:5432/db",
  [LIVE_HASH_SECRET_ENV]: SECRET,
  DPDP_SIGNIN_WORDING_APPROVED: "1",
  DPDP_SIGNIN_MAIL_KEY: "k-test",
  DPDP_SIGNIN_MAIL_FROM: "sender@example.com",
  DPDP_SIGNIN_LINK_BASE: "https://dpdp.example.com",
}

type Seen = Array<{ text: string; params: unknown[] }>

// A fake driver: the role check answers as told; count queries see zero rows, so every limit has room.
function recordingPg(seen: Seen, bypass = true): PgLike {
  const make = (): PgLike => ({
    unsafe: async (text, params) => {
      seen.push({ text, params: params ?? [] })
      if (text.includes("pg_roles")) return [{ rolbypassrls: bypass }]
      return text.includes("count(*)") ? [{ n: 0 }] : []
    },
    begin: async (fn) => fn(make()),
  })
  return make()
}

async function plainSha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Builds the route dependencies on the real store, over the fake driver, with a fake send. */
function depsOn(seen: Seen, opts: { bypass?: boolean; send?: (to: string, token: string) => Promise<void> } = {}) {
  const pg = recordingPg(seen, opts.bypass ?? true)
  const sql = sqlClientFromPg(pg)
  const store = createSigninStore(sql, { requestLimit: 5, requestWindowMs: 900_000, now: () => NOW })
  const sent: string[] = []
  const send = opts.send ?? (async (to: string) => {
    sent.push(to)
  })
  const deps = buildRouteDeps({
    store,
    now: () => NOW,
    send,
    registered,
    hash: (s) => hmacSha256Hex(SECRET, s),
    assertRole: makeAssertRole(sql),
  })
  return { deps, sent }
}

describe("fails closed at the environment level", () => {
  test("no connection string, or an empty one: null", () => {
    const pgFactory = () => recordingPg([])
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_DB_ENV]: undefined }, pgFactory, registered })).toBeNull()
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_DB_ENV]: "" }, pgFactory, registered })).toBeNull()
  })
  test("no hash secret, or a short one: null (a plain hash is never used)", () => {
    const pgFactory = () => recordingPg([])
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_HASH_SECRET_ENV]: undefined }, pgFactory, registered })).toBeNull()
    expect(liveRouteDepsFromEnv({ env: { ...base, [LIVE_HASH_SECRET_ENV]: "short" }, pgFactory, registered })).toBeNull()
  })
  test("no driver instance: null", () => {
    expect(liveRouteDepsFromEnv({ env: base, registered })).toBeNull()
  })
  test("a driver factory that throws: null (its message, which may hold the URL, is not used)", () => {
    const pgFactory = () => {
      throw new Error("cannot connect to postgres://user:pw@host")
    }
    expect(liveRouteDepsFromEnv({ env: base, pgFactory, registered })).toBeNull()
  })
  test("the wording is not approved in code: null, even with the environment switch on", () => {
    const pgFactory = () => recordingPg([])
    expect(liveRouteDepsFromEnv({ env: base, pgFactory, registered })).toBeNull()
  })
})

describe("the store-level dependencies", () => {
  test("every well-formed request is counted by one atomic claim keyed by a keyed hash, never the raw address", async () => {
    const seen: Seen = []
    const { deps } = depsOn(seen)
    expect(await deps.claimIp("1.2.3.4", NOW)).toEqual({ ok: true })
    expect(seen.some((s) => s.text.includes("pg_advisory_xact_lock"))).toBe(true)
    expect(seen.some((s) => s.text.startsWith("INSERT INTO console_signin_requests"))).toBe(true)
  })

  test("the raw IP and a plain SHA-256 of it never reach the database", async () => {
    const seen: Seen = []
    const { deps } = depsOn(seen)
    await deps.claimIp("1.2.3.4", NOW)
    const everything = JSON.stringify(seen)
    expect(everything).not.toContain("1.2.3.4")
    expect(everything).not.toContain(await plainSha256Hex("1.2.3.4"))
  })

  test("a registered send goes through the injected send only, and is sent once", async () => {
    const seen: Seen = []
    const { deps, sent } = depsOn(seen)
    expect(await deps.requestLink("owner@example.com", async () => true)).toEqual({ ok: true })
    expect(sent).toEqual(["owner@example.com"])
  })

  test("the send ceiling is counted under its own key, not under an address key", async () => {
    const seen: Seen = []
    const { deps } = depsOn(seen)
    expect(await deps.claimSend(NOW)).toEqual({ ok: true })
    expect(seen.some((s) => s.params.includes("send:all"))).toBe(true)
  })

  test("the use route has its own per-network claim", async () => {
    const seen: Seen = []
    const { deps } = depsOn(seen)
    expect(await deps.claimUse("1.2.3.4", NOW)).toEqual({ ok: true })
    expect(seen.some((s) => s.params.some((p) => typeof p === "string" && p.startsWith("use-ip:")))).toBe(true)
  })
})

describe("database role (fail closed without RLS bypass)", () => {
  test("a role that is subject to row level security is refused: the claim throws and nothing is recorded", async () => {
    const seen: Seen = []
    const { deps } = depsOn(seen, { bypass: false })
    await expect(deps.claimIp("1.2.3.4", NOW)).rejects.toThrow("BYPASSRLS")
    expect(seen.some((s) => s.text.startsWith("INSERT"))).toBe(false)
  })

  test("the use route checks the role too (no path skips it)", async () => {
    const seen: Seen = []
    const { deps } = depsOn(seen, { bypass: false })
    await expect(deps.useLink("some-token")).rejects.toThrow("BYPASSRLS")
    await expect(deps.claimUse("1.2.3.4", NOW)).rejects.toThrow("BYPASSRLS")
  })

  test("the role check runs once and a bypass role passes", async () => {
    const seen: Seen = []
    const { deps } = depsOn(seen)
    await deps.claimIp("1.2.3.4", NOW)
    await deps.claimIp("5.6.7.8", NOW)
    expect(seen.filter((s) => s.text.includes("pg_roles")).length).toBe(1)
  })
})

// Every store path runs the role check first (audit V6, N1). The fake store records each call; the role check always fails,
// so a path that reaches the store would be visible as a recorded call.
describe("the role check runs before every store path (audit V6 N1)", () => {
  function refusingRoleDeps() {
    const calls: string[] = []
    const store = {
      claimKeySlot: async (key: string) => {
        calls.push(`claim:${key}`)
        return { ok: true as const }
      },
      claimRequestSlot: async () => {
        calls.push("request-slot")
        return true
      },
      listFailureTimes: async () => {
        calls.push("failures")
        return []
      },
      insertLink: async () => {
        calls.push("insert-link")
      },
      findLink: async () => {
        calls.push("find-link")
        return null
      },
      markUsedIfUnused: async () => {
        calls.push("mark-used")
        return null
      },
      recordFailure: async () => {
        calls.push("record-failure")
      },
      audit_event: async () => {
        calls.push("audit")
      },
    }
    const deps = buildRouteDeps({
      store: store as unknown as SigninStore,
      now: () => NOW,
      send: async () => {
        calls.push("send")
      },
      registered,
      hash: async (s) => s,
      assertRole: async () => {
        throw new Error("database role cannot see all rows (BYPASSRLS required)")
      },
    })
    return { deps, calls }
  }

  test("claimIp, claimSend, claimUnregistered, claimUseAll and claimUse all refuse before any store call", async () => {
    for (const run of [
      (d: ReturnType<typeof refusingRoleDeps>["deps"]) => d.claimIp("1.2.3.4", NOW),
      (d: ReturnType<typeof refusingRoleDeps>["deps"]) => d.claimSend(NOW),
      (d: ReturnType<typeof refusingRoleDeps>["deps"]) => d.claimUnregistered(NOW),
      (d: ReturnType<typeof refusingRoleDeps>["deps"]) => d.claimUseAll(NOW),
      (d: ReturnType<typeof refusingRoleDeps>["deps"]) => d.claimUse("1.2.3.4", NOW),
    ]) {
      const { deps, calls } = refusingRoleDeps()
      await expect(run(deps)).rejects.toThrow("BYPASSRLS")
      expect(calls).toEqual([])
    }
  })

  test("requestLink and useLink refuse before any store call", async () => {
    const { deps, calls } = refusingRoleDeps()
    await expect(deps.requestLink("owner@example.com", async () => true)).rejects.toThrow("BYPASSRLS")
    await expect(deps.useLink("some-token")).rejects.toThrow("BYPASSRLS")
    expect(calls).toEqual([])
  })

  test("the refusal-audit cap runs ensureRole first (pinned in the source, since it is reached only through the service)", () => {
    const src = readFileSync(new URL("./console-signin-live.ts", import.meta.url), "utf8")
    const line = src.split("\n").find((l) => l.includes("allowRefusalAudit: async"))
    expect(line).toBeDefined()
    expect(line).toContain("await ensureRole()")
  })
})
