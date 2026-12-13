// Sign-in REAL-POSTGRES CHECK (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPGCHECK. Date: 2026-12-13.
// Plain English: proves on a REAL Postgres what the fake-based tests cannot: the per-key lock and count, the role rule, and the
// two retention windows of the prune. It runs ONLY against a local throwaway database. It never touches a hosted project.
// Checks (exactly four PASS lines when everything holds):
//   1. 30 parallel claims on one key with a limit of 20: exactly 20 succeed (the advisory lock serialises the count and insert).
//   2. The connecting role has BYPASSRLS (the same rule as the live code: rolbypassrls = true; table ownership is NOT accepted).
//   3. Rate-limit window: request and failure rows older than 1 day are deleted; rows from 1 hour ago are kept.
//   4. 180-day window: link and audit rows older than 180 days are deleted; rows from 100 days ago are kept.
// Every table name is schema-qualified through the connection's search_path, which is set on EVERY pooled connection.
// Run: from dpdp-app, with DPDP_SIGNIN_TEST_DB_URL set to a local URL. See docs/technical/SIGNIN_RETENTION_AND_PG_CHECK.md.
import postgres from "postgres"
import { readFileSync } from "node:fs"
import { createSigninStore } from "../src/lib/console-signin-store"
import { sqlClientFromPg } from "../src/lib/console-signin-pg"
import { assertLocalDatabaseUrl, isLoopbackServerAddr } from "./signin-pg-guard"

// F1: the whole URL is checked against the allow-list first, before any connection is made (see signin-pg-guard.ts).
const url = process.env.DPDP_SIGNIN_TEST_DB_URL
assertLocalDatabaseUrl(url)

const schema = `signin_check_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`
const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()
let failed = 0
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`)
  if (!ok) failed++
}

// The admin connection creates the schema; the working connections get search_path set on every pooled connection.
const admin = postgres(url as string, { max: 1, onnotice: () => {} })
const withPath = (max: number) => postgres(url as string, { max, onnotice: () => {}, connection: { search_path: schema } })
let sql: ReturnType<typeof withPath> | null = null

// F1: the server must answer on loopback (or a Unix socket) BEFORE any DDL runs. Refusing here also skips the cleanup below.
const addr = await admin.unsafe("select inet_server_addr()::text as a")
if (!isLoopbackServerAddr(addr[0]?.a ?? null)) {
  await admin.end()
  throw new Error("refused: the server address is not loopback")
}

try {
  await admin.unsafe(`create schema ${schema}`)
  const migrate = withPath(1)
  // 0003 (the prune) is applied here ONLY inside this throwaway database, so its SQL function can be run and counted.
  // Its revoke lines are skipped: a local database may not have the anon and authenticated roles. The function is public.dpdp_signin_prune().
  for (const f of ["../../db/console/0001_console_roles.sql", "../../db/console/0002_console_signin_tables.sql", "../../db/console/0003_console_signin_prune.sql"]) {
    const text = readFileSync(new URL(f, import.meta.url), "utf8").split("\n").filter((line) => !/^\s*revoke\b/i.test(line)).join("\n")
    await migrate.unsafe(text)
  }
  await migrate.end()

  sql = withPath(40)
  const pg = sqlClientFromPg(sql as never)
  const store = createSigninStore(pg, { requestLimit: 5, requestWindowMs: 900_000, now: () => NOW })

  // 1. Parallel claims.
  const results = await Promise.all(Array.from({ length: 30 }, () => store.claimKeySlot("ip:parallel", NOW, 20, 900_000)))
  check("30 parallel claims: exactly 20 succeed", results.filter((r) => r.ok).length === 20)

  // 2. Role rule (the code's rule: BYPASSRLS only).
  const role = await sql.unsafe("select rolbypassrls from pg_roles where rolname = current_user")
  check("connecting role has BYPASSRLS", role[0]?.rolbypassrls === true)

  // 3. Rate-limit window (1 day).
  await sql.unsafe(`insert into console_signin_requests (address_key, at_ms) values ('req-old', ${NOW - 2 * DAY}), ('req-new', ${NOW - 3600_000})`)
  await sql.unsafe(`insert into console_signin_failures (address_key, at_ms) values ('fail-old', ${NOW - 2 * DAY}), ('fail-new', ${NOW - 3600_000})`)
  // 4. Long window (180 days) for links and audit lines.
  await sql.unsafe(`insert into console_signin_links (id, address_key, exact_address, token_hash, issued_at_ms, used) values ('link-old', 'k', 'a@example.com', 'h-old', ${NOW - 200 * DAY}, false), ('link-new', 'k', 'a@example.com', 'h-new', ${NOW - 100 * DAY}, false)`)
  await sql.unsafe(`insert into console_audit_events (kind, actor, at_ms) values ('x', 'a', ${NOW - 200 * DAY}), ('y', 'a', ${NOW - 100 * DAY})`)

  // The SQL function itself is what the gate runs (the same statement pg_cron will run).
  await sql.unsafe("select public.dpdp_signin_prune()")

  const left = async (table: string, col: string) => (await sql!.unsafe(`select ${col} as v from ${table}`)).map((r) => String(r.v))
  const reqs = await left("console_signin_requests", "address_key")
  const fails = await left("console_signin_failures", "address_key")
  check("dpdp_signin_prune, 1-day window: rows 2 days old are deleted and rows 1 hour old are kept", !reqs.includes("req-old") && reqs.includes("req-new") && !fails.includes("fail-old") && fails.includes("fail-new"))
  const links = await left("console_signin_links", "id")
  const audit = await left("console_audit_events", "kind")
  check("dpdp_signin_prune, 180-day window: rows 200 days old are deleted and rows 100 days old are kept", !links.includes("link-old") && links.includes("link-new") && !audit.includes("x") && audit.includes("y"))
} finally {
  if (sql) await sql.end()
  await admin.unsafe("drop function if exists public.dpdp_signin_prune()").catch(() => undefined)
  await admin.unsafe(`drop schema if exists ${schema} cascade`).catch(() => undefined)
  await admin.end()
}
console.log(failed === 0 ? "ALL CHECKS PASSED" : `${failed} CHECK(S) FAILED`)
process.exit(failed === 0 ? 0 : 1)
