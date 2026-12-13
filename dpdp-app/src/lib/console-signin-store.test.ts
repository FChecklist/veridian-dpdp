// Console sign-in STORE ADAPTER (P07 PR 3). Tests first.
// The adapter implements SigninStore on top of an injected SQL client. Tests use a fake client that records
// the SQL and the parameters, so we can check the statements are the atomic ones the service relies on.
// Nothing here touches a real database. The migration is a DRAFT and is never applied (owner step).
import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { createSigninStore, type SqlClient } from "./console-signin-store"

type Call = { sql: string; params: unknown[] }
function fakeSql(rows: Array<Array<Record<string, unknown>>> = []) {
  const calls: Call[] = []
  const events: string[] = []
  const queue = [...rows]
  const q: SqlClient = {
    query: async (sql, params) => {
      calls.push({ sql, params })
      events.push("q")
      return queue.shift() ?? []
    },
    tx: async (fn) => {
      events.push("begin")
      const out = await fn(q)
      events.push("commit")
      return out
    },
  }
  return { q, calls, events }
}
const NOW = 10_000_000
const store = (q: SqlClient) => createSigninStore(q, { requestLimit: 5, requestWindowMs: 900_000, now: () => NOW })

describe("audit A round on b71c027", () => {
  test("the rate-limit transaction sets READ COMMITTED first (the lock-then-count order depends on it)", async () => {
    const { q, calls } = fakeSql([[], [], [{ n: 0 }], []])
    await store(q).claimRequestSlot("a@example.com", 1000)
    expect(calls[0].sql).toBe("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
    expect(calls[1].sql).toContain("pg_advisory_xact_lock")
  })
  test("the failure history is NOT pruned by age (the lock note forbids it): the read has no age cutoff", async () => {
    const { q, calls } = fakeSql([[{ at_ms: "1000" }, { at_ms: "2000" }]])
    expect(await store(q).listFailureTimes("a@example.com")).toEqual([1000, 2000])
    expect(calls[0].params).toEqual(["a@example.com"])
  })
  test("unsafe store limits are refused at creation (no silent lock-off)", () => {
    expect(() => createSigninStore(fakeSql().q, { requestLimit: 0, requestWindowMs: 900_000, now: () => NOW })).toThrow()
    expect(() => createSigninStore(fakeSql().q, { requestLimit: 5, requestWindowMs: 0, now: () => NOW })).toThrow()
    expect(() => createSigninStore(fakeSql().q, { requestLimit: 5, requestWindowMs: 900_000.5, now: () => NOW })).toThrow()
    expect(() => createSigninStore(fakeSql().q, { requestLimit: 2.5, requestWindowMs: 900_000, now: () => NOW })).toThrow()
    expect(() => createSigninStore(fakeSql().q, { requestLimit: 5, requestWindowMs: 900_000, now: undefined as never })).toThrow()
  })
  test("an unexpected count result fails CLOSED (throws), never grants the slot", async () => {
    const { q } = fakeSql([[], []])
    await expect(store(q).claimRequestSlot("a@example.com", 1000)).rejects.toThrow()
  })
})

describe("claimRequestSlot (the rate limit, one atomic step)", () => {
  test("runs inside a transaction: lock first, then count, then insert only under the limit", async () => {
    const { q, calls, events } = fakeSql([[], [], [{ n: 0 }], []])
    expect(await store(q).claimRequestSlot("a@example.com", 1000)).toBe(true)
    expect(events[0]).toBe("begin")
    expect(events[events.length - 1]).toBe("commit")
    expect(calls[1].sql).toContain("pg_advisory_xact_lock")
    expect(calls[2].sql).toContain("count(*)")
    expect(calls[3].sql).toContain("INSERT INTO console_signin_requests")
  })
  test("at the limit: no insert, and the answer is false", async () => {
    const { q, calls } = fakeSql([[], [], [{ n: 5 }]])
    expect(await store(q).claimRequestSlot("a@example.com", 1000)).toBe(false)
    expect(calls.some((c) => c.sql.includes("INSERT"))).toBe(false)
  })
})

describe("used links", () => {
  test("markUsedIfUnused is one conditional UPDATE and returns the row only to the caller that claimed it", async () => {
    const { q, calls } = fakeSql([[{ id: "i1", address_key: "a@example.com", exact_address: "a@example.com", token_hash: "h", issued_at_ms: "1000", used: true }]])
    const r = await store(q).markUsedIfUnused("h")
    expect(calls[0].sql).toContain("UPDATE console_signin_links SET used = true WHERE token_hash = $1 AND used = false")
    expect(calls[0].params).toEqual(["h"])
    expect(r?.issuedAt).toBe(1000)
  })
  test("with notBeforeMs the SAME UPDATE also refuses an expired link", async () => {
    const { q, calls } = fakeSql([[]])
    expect(await store(q).markUsedIfUnused("h", 5000)).toBeNull()
    expect(calls[0].sql).toContain("AND used = false AND issued_at_ms >= $2")
    expect(calls[0].params).toEqual(["h", 5000])
  })
  test("a second use finds no row and gets null", async () => {
    const { q } = fakeSql([[]])
    expect(await store(q).markUsedIfUnused("h")).toBeNull()
  })
  test("findLink returns null for an unknown hash", async () => {
    const { q } = fakeSql([[]])
    expect(await store(q).findLink("nope")).toBeNull()
  })
  test("insertLink stores only the token hash column (never a token)", async () => {
    const { q, calls } = fakeSql([[]])
    await store(q).insertLink({ id: "i", addressKey: "a@example.com", exactAddress: "a@example.com", tokenHash: "h", issuedAt: 1000, used: false })
    expect(calls[0].sql).toContain("token_hash")
    expect(calls[0].sql).not.toMatch(/\btoken\b(?!_hash)/)
  })
})

describe("failures and audit", () => {
  test("listFailureTimes returns the failure times ordered by time", async () => {
    const { q, calls } = fakeSql([[{ at_ms: "1000" }, { at_ms: "2000" }]])
    const out = await store(q).listFailureTimes("a@example.com")
    expect(out).toEqual([1000, 2000])
    expect(calls[0].sql).toContain("ORDER BY at_ms")
  })
  test("recordFailure and audit_event insert with parameters, not interpolated values", async () => {
    const { q, calls } = fakeSql([[], []])
    await store(q).recordFailure("a@example.com", 1234)
    await store(q).audit_event({ kind: "signin_refused", actor: "h1", at: 1234 })
    for (const c of calls) {
      expect(c.sql).not.toContain("a@example.com")
      expect(c.sql).not.toContain("1234")
    }
    expect(calls[1].sql).toContain("INSERT INTO console_audit_events")
  })
})

describe("the draft migration", () => {
  const path = join(import.meta.dir, "..", "..", "..", "db", "console", "0002_console_signin_tables.sql")
  test("the header records the application to verdian-ai (DEC-P07-011), and the file creates only the sign-in tables", () => {
    const sql = readFileSync(path, "utf8")
    expect(sql.split("\n")[0]).toContain("APPLIED to verdian-ai")
    expect(sql).toContain("DRAFT")
    expect(sql).toContain("create table if not exists console_signin_links")
    expect(sql).toContain("create table if not exists console_signin_requests")
    expect(sql).toContain("create table if not exists console_signin_failures")
    expect(sql).toContain("create table if not exists console_audit_events")
    expect(sql.replace(/--.*$/gm, "")).not.toMatch(/\b(insert|update|delete|drop|truncate)\b/i)
  })
  test("no workflow or script reads the db/console folder (nothing runs the migration)", () => {
    const wf = join(import.meta.dir, "..", "..", "..", ".github", "workflows")
    for (const f of readdirSync(wf)) {
      expect(readFileSync(join(wf, f), "utf8")).not.toContain("db/console")
    }
  })
})

describe("the atomic IP and global claim (concurrency)", () => {
  const lim = { ipLimit: 20, allLimit: 300, windowMs: 900_000 }
  test("runs in one transaction: both keys locked (fixed order), both counted, insert only after both pass", async () => {
    const { q, calls, events } = fakeSql([[], [], [], [{ n: 0 }], [{ n: 0 }], []])
    expect(await store(q).claimGuardSlots("ip:b", "all", NOW, lim)).toEqual({ ok: true })
    expect(events).toEqual(["begin", "q", "q", "q", "q", "q", "q", "commit"])
    expect(calls[0].sql).toBe("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
    // the locks come first, sorted: "all" before "ip:b"
    expect(calls[1].params).toEqual(["all"])
    expect(calls[2].params).toEqual(["ip:b"])
    expect(calls[calls.length - 1].sql).toContain("INSERT INTO console_signin_requests")
  })
  test("the IP limit refuses before any insert, and names the reason", async () => {
    const { q, calls } = fakeSql([[], [], [], [{ n: 20 }]])
    expect(await store(q).claimGuardSlots("ip:b", "all", NOW, lim)).toEqual({ ok: false, reason: "ip_rate_limited" })
    expect(calls.some((c) => c.sql.startsWith("INSERT"))).toBe(false)
  })
  test("the global limit refuses before any insert", async () => {
    const { q, calls } = fakeSql([[], [], [], [{ n: 0 }], [{ n: 300 }]])
    expect(await store(q).claimGuardSlots("ip:b", "all", NOW, lim)).toEqual({ ok: false, reason: "global_rate_limited" })
    expect(calls.some((c) => c.sql.startsWith("INSERT"))).toBe(false)
  })
  test("an unexpected count fails closed (throws)", async () => {
    const { q } = fakeSql([[], [], [], []])
    await expect(store(q).claimGuardSlots("ip:b", "all", NOW, lim)).rejects.toThrow()
  })
})
