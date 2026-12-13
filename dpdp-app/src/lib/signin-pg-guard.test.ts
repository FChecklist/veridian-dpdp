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
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost/db?host=db.example.supabase.co")).toThrow("refused")
  })
  test("any other query parameter is refused (hostaddr, port, options, sslmode)", () => {
    for (const q of ["hostaddr=203.0.113.5", "port=6543", "options=-c%20x", "sslmode=require"]) {
      expect(() => assertLocalDatabaseUrl(`postgres://u:p@localhost/db?${q}`)).toThrow("refused")
    }
  })
  test("a second @ in the authority is refused (the last-@ trick)", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@evil.example.com@localhost/db")).toThrow("refused")
  })
  test("a # with an @ after it is refused (the fragment hides the rest)", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost/db#@evil.example.com")).toThrow("refused")
  })
  test("a backslash is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost\\evil.example.com/db")).toThrow("refused")
  })
  test("a trailing dot on the host is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost./db")).toThrow("refused")
  })
  test("a comma or a percent sign in the host part is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost,db.example.com/db")).toThrow("refused")
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost%2Fsocket/db")).toThrow("refused")
  })
  test("a hosted host name is refused", () => {
    expect(() => assertLocalDatabaseUrl("postgres://u:p@db.pcrjmlpuqsbocqfwoxod.supabase.co:5432/postgres")).toThrow("refused")
  })
  test("a missing, wrong-scheme or invalid URL is refused", () => {
    expect(() => assertLocalDatabaseUrl(undefined)).toThrow("set DPDP_SIGNIN_TEST_DB_URL")
    expect(() => assertLocalDatabaseUrl("mysql://u:p@localhost/db")).toThrow("refused")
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

describe("the guard: the cases audit V3 asked for", () => {
  const refused = (u: string) => expect(() => assertLocalDatabaseUrl(u)).toThrow("refused")
  test("a CR or LF inside the string is refused", () => {
    refused("postgres://u:p@localhost/db\n")
    refused("postgres://u:p@localhost\r/db")
    refused("postgres://u:p@local\nhost/db")
  })
  test("a unicode host (a look-alike letter) is refused, and unicode in the password is refused", () => {
    refused("postgres://u:p@lоcalhost/db") // Cyrillic o in the host
    refused("postgres://uü:p@localhost/db") // non-ASCII user
  })
  test("localhost.evil.com is refused (a prefix of a local name is not a local name)", () => {
    refused("postgres://u:p@localhost.evil.com/db")
  })
  test("an IPv4-mapped IPv6 host is refused (only [::1] is allowed)", () => {
    refused("postgres://u:p@[::ffff:127.0.0.1]/db")
  })
  test("a non-digit port is refused", () => {
    refused("postgres://u:p@localhost:abc/db")
    refused("postgres://u:p@localhost:5432x/db")
  })
  test("an uppercase POSTGRES:// scheme is refused (the allow-list is lowercase only)", () => {
    refused("POSTGRES://u:p@localhost/db")
  })
  test("port 99999 is refused, port 0 is refused, and port 65535 is accepted", () => {
    refused("postgres://u:p@localhost:99999/db")
    refused("postgres://u:p@localhost:0/db")
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost:65535/db")).not.toThrow()
    expect(() => assertLocalDatabaseUrl("postgres://u:p@localhost:1/db")).not.toThrow()
  })
})

describe("the guard: the last cases from audit W4", () => {
  const refused = (u: string) => expect(() => assertLocalDatabaseUrl(u)).toThrow("refused")
  test("a space anywhere in the URL is refused", () => {
    refused("postgres://u:p@local host/db")
    refused("postgres://u:p @localhost/db")
  })
  test("a percent sign in the userinfo is refused (an encoded credential is not allowed)", () => {
    refused("postgres://u%41:p@localhost/db")
    refused("postgres://u:p%40x@localhost/db")
  })
  test("an uppercase host is refused (the allow-list is lowercase only)", () => {
    refused("postgres://u:p@LOCALHOST/db")
  })
  test("an empty port (a colon with no number) is refused", () => {
    refused("postgres://u:p@localhost:/db")
  })
})
