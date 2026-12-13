// Sign-in REAL-POSTGRES CHECK (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPGCHECK. Date: 2026-12-13.
// Plain English: proves the rate-limit lock, the count and the insert behave on a REAL Postgres, which the fake-based tests
// cannot show. It runs ONLY against a local throwaway database. It never touches the live project.
// What it does: (1) refuses any URL whose host is not localhost / 127.0.0.1 / ::1; (2) creates a private schema with a random
// name; (3) applies db/console/0001 and 0002 inside that schema; (4) fires 30 parallel per-key claims and expects exactly
// 20 to succeed; (5) checks the role-bypass query; (6) runs the 180-day prune on an old row; (7) drops its schema.
// Run: bun run scripts/signin-pg-check.ts  (needs DPDP_SIGNIN_TEST_DB_URL and the postgres driver; see the checklist).
import postgres from "postgres"
import { readFileSync } from "node:fs"
import { createSigninStore } from "../src/lib/console-signin-store"
import { sqlClientFromPg } from "../src/lib/console-signin-pg"
import { pruneSigninTables, SIGNIN_RETENTION_MS } from "../src/lib/console-signin-prune"

const url = process.env.DPDP_SIGNIN_TEST_DB_URL
if (!url) throw new Error("set DPDP_SIGNIN_TEST_DB_URL to a LOCAL throwaway database")
const host = new URL(url).hostname
if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(host)) {
  throw new Error("refused: this check runs only against a local database, never a hosted project")
}

const schema = `signin_check_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`
const sql = postgres(url, { max: 40, onnotice: () => {} })
const pg = sqlClientFromPg(sql as never)
const NOW = Date.now()
let failed = 0
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`)
  if (!ok) failed++
}

try {
  await sql.unsafe(`create schema ${schema}`)
  await sql.unsafe(`set search_path to ${schema}`)
  for (const f of ["../../db/console/0001_console_roles.sql", "../../db/console/0002_console_signin_tables.sql"]) {
    await sql.unsafe(readFileSync(new URL(f, import.meta.url), "utf8"))
  }
  const store = createSigninStore(pg, { requestLimit: 5, requestWindowMs: 900_000, now: () => NOW })

  // 30 parallel claims on one key, limit 20: exactly 20 may succeed (the advisory lock makes the count and insert one step).
  const results = await Promise.all(Array.from({ length: 30 }, () => store.claimKeySlot("ip:parallel", NOW, 20, 900_000)))
  check("30 parallel claims: exactly 20 succeed", results.filter((r) => r.ok).length === 20)

  // The role check: the connecting role should bypass RLS for the store to see rows (owner/service role).
  const rows = await sql.unsafe("select rolbypassrls from pg_roles where rolname = current_user")
  check("connecting role has BYPASSRLS (or is the table owner)", rows[0]?.rolbypassrls === true || (await sql.unsafe("select tableowner from pg_tables where tablename = 'console_signin_requests'"))[0]?.tableowner === (await sql.unsafe("select current_user"))[0].current_user)

  // Prune: an old request row goes, a fresh one stays.
  await sql.unsafe(`insert into console_signin_requests (address_key, at_ms) values ('old', ${NOW - SIGNIN_RETENTION_MS - 1000}), ('fresh', ${NOW})`)
  await pruneSigninTables(pg, NOW)
  const left = await sql.unsafe("select address_key from console_signin_requests where address_key in ('old','fresh')")
  check("prune removes the 180-day-old row and keeps the fresh one", left.length === 1 && left[0].address_key === "fresh")
} finally {
  await sql.unsafe(`drop schema if exists ${schema} cascade`).catch(() => undefined)
  await sql.end()
}
console.log(failed === 0 ? "ALL CHECKS PASSED" : `${failed} CHECK(S) FAILED`)
process.exit(failed === 0 ? 0 : 1)
