// Tests for the real-Postgres check guard (P07, F1). Pure functions only: no network. The guard runs BEFORE any connection.
import { describe, expect, test } from "bun:test"
import { assertLocalDatabaseUrl, isLoopbackServerAddr } from "../../scripts/signin-pg-guard"

describe("the local-database guard (F1, audit W)", () => {
  test("a plain localhost URL is accepted", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost:5432/db")).not.toThrow()
    expect(() => assertLocalDatabaseUrl("postgres://u:p@127.0.0.1/db")).not.toThrow()
    expect(() => assertLocalDatabaseUrl("postgresql://u:p@[::1]:5432/db")).not.toThrow()
  })
  test("the ?host= query parameter is refused even when the URL host is local", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost/db?host=db.example.supabase.co")).toThrow("no query")
  })
  test("any other query parameter is refused (hostaddr, port, options, sslmode)", () => {
    for (const q of ["hostaddr=203.0.113.5", "port=6543", "options=-c%20x", "sslmode=require"]) {
      expect(() => assertLocalDatabaseUrl(`postgres://u:p@localhost/db?${q}`)).toThrow("no query")
    }
  })
  test("a second @ in the authority is refused (the last-@ trick)", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@evil.example.com@localhost/db")).toThrow("more than one @")
  })
  test("a # with an @ after it is refused (the fragment hides the rest)", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost/db#@evil.example.com")).toThrow("no query, no fragment")
  })
  test("a backslash is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost\\evil.example.com/db")).toThrow("backslash")
  })
  test("a trailing dot on the host is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost./db")).toThrow("single plain local host")
  })
  test("a comma or a percent sign in the host part is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost,db.example.com/db")).toThrow("single plain local host")
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost%2Fsocket/db")).toThrow("single plain local host")
  })
  test("a hosted host name is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@db.pcrjmlpuqsbocqfwoxod.supabase.co:5432/postgres")).toThrow("only against a local")
  })
  test("a missing, wrong-scheme or invalid URL is refused", () => {
    expect(() => assertLocalDatabaseUrl(undefined)).toThrow("set DPDP_SIGNIN_TEST_DB_URL")
    expect(() => assertLocalDatabaseUrl("mysql://u:p@localhost/db")).toThrow("must start with postgres")
    expect(() => assertLocalDatabaseUrl("postgres://")).toThrow()
  })
})

describe("the server address after connecting (F1)", () => {
  test("loopback addresses and a Unix socket (no address) pass", () => {
    expect(isLoopbackServerAddr("127.0.0.1")).toBe(true)
    expect(isLoopbackServerAddr("::1")).toBe(true)
    expect(isLoopbackServerAddr(null)).toBe(true)
  })
  test("any other address fails", () => {
    expect(isLoopbackServerAddr("203.0.113.5")).toBe(false)
    expect(isLoopbackServerAddr("2400:cb00::1")).toBe(false)
  })
})
