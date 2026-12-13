// Sign-in retention prune tests (P07). Fake SQL only: the statements and the cutoffs are checked.
import { describe, expect, test } from "bun:test"
import { pruneSigninTables, RATE_LIMIT_RETENTION_MS, SIGNIN_RETENTION_MS } from "./console-signin-prune"
import type { SqlClient, SqlRow } from "./console-signin-store"

function fakeSql() {
  const events: string[] = []
  const params: unknown[][] = []
  const make = (): SqlClient => ({
    query: async (sql: string, p: unknown[]): Promise<SqlRow[]> => {
      events.push(sql)
      params.push(p)
      return []
    },
    tx: async <T>(fn: (q: SqlClient) => Promise<T>): Promise<T> => {
      events.push("begin")
      const r = await fn(make())
      events.push("commit")
      return r
    },
  })
  return { db: make(), events, params }
}

const NOW = 1_000_000_000_000

describe("retention prune", () => {
  test("rate-limit rows are kept 1 day; links and audit lines 180 days", () => {
    expect(RATE_LIMIT_RETENTION_MS).toBe(24 * 60 * 60 * 1000)
    expect(SIGNIN_RETENTION_MS).toBe(180 * 24 * 60 * 60 * 1000)
  })
  test("the four tables are pruned in one transaction with the right cutoff for each", async () => {
    const { db, events, params } = fakeSql()
    await pruneSigninTables(db, NOW)
    expect(events[0]).toBe("begin")
    expect(events[events.length - 1]).toBe("commit")
    const deletes = events.filter((e) => e.startsWith("DELETE"))
    expect(deletes.length).toBe(4)
    expect(deletes.some((d) => d.includes("console_signin_requests") && d.includes("at_ms"))).toBe(true)
    expect(deletes.some((d) => d.includes("console_signin_failures") && d.includes("at_ms"))).toBe(true)
    expect(deletes.some((d) => d.includes("console_signin_links") && d.includes("issued_at_ms"))).toBe(true)
    expect(deletes.some((d) => d.includes("console_audit_events") && d.includes("at_ms"))).toBe(true)
    const cutoffs = params.filter((p) => p.length === 1).map((p) => p[0])
    expect(cutoffs.filter((c) => c === NOW - RATE_LIMIT_RETENTION_MS).length).toBe(2)
    expect(cutoffs.filter((c) => c === NOW - SIGNIN_RETENTION_MS).length).toBe(2)
  })
  test("a non-finite clock throws and deletes nothing", async () => {
    const { db, events } = fakeSql()
    await expect(pruneSigninTables(db, Number.NaN)).rejects.toThrow("finite clock")
    expect(events.length).toBe(0)
  })
})
