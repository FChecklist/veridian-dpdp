// Sign-in REAL-POSTGRES CHECK (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPGCHECK. Date: 2026-12-13.
// Plain English: proves on a REAL Postgres what the fake-based tests cannot: the per-key lock and count, the role rule, and
// the SQL prune function public.dpdp_signin_prune() with its two retention windows. It runs ONLY against a local throwaway
// database. It never touches a hosted project.
//
// WHAT IT CREATES AND DROPS (N3): the check first REFUSES if any of these already exists in the database: the sign-in tables in
// public (console_signin_links, console_signin_requests, console_signin_failures, console_audit_events, dpdp_console_roles),
// the function public.dpdp_signin_prune(), or the roles anon and authenticated is fine (they are created only if missing, and
// dropped again only if this check created them). It then creates, in public: the tables by running 0001 and 0002, and the
// function by running 0003 (unchanged, including its revoke lines: N4). At the end it drops all of them. The database is
// left as it was found.
//
// WHY public, not a private schema: the prune function pins its search_path to public (0003), so the check must create the
// tables in public too. A check that set its own search_path would hide a missing pin (audit V6 B4).
//
// Checks (exactly four PASS lines when everything holds):
//   1. 30 parallel claims on one key with a limit of 20: exactly 20 succeed (the advisory lock serialises the count and insert).
//   2. The connecting role has BYPASSRLS (the code's rule: rolbypassrls = true; table ownership is NOT accepted).
//   3. select public.dpdp_signin_prune(): request and failure rows 2 days old are deleted; rows 1 hour old are kept.
//   4. select public.dpdp_signin_prune(): link and audit rows 200 days old are deleted; rows 100 days old are kept.
//
// METHOD (W6 Docker note): the loopback check uses inet_server_addr(). Run the check against a NATIVE local Postgres on the
// machine (a local install on 127.0.0.1 or ::1). A Docker container with a published port makes the server see a bridge address,
// and the check refuses by design (it fails closed). Do not relax the check for Docker.
import postgres from "postgres"
import { readFileSync } from "node:fs"
import { createSigninStore } from "../src/lib/console-signin-store"
import { sqlClientFromPg } from "../src/lib/console-signin-pg"
import { assertLocalDatabaseUrl, isLoopbackServerAddr } from "./signin-pg-guard"

// F1: the whole URL is checked against the allow-list first, before any connection is made (see signin-pg-guard.ts).
const url = process.env.DPDP_SIGNIN_TEST_DB_URL
assertLocalDatabaseUrl(url)

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()
const OWNED_TABLES = ["console_signin_links", "console_signin_requests", "console_signin_failures", "console_audit_events", "dpdp_console_roles"]
let failed = 0
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`)
  if (!ok) failed++
}

const conn = postgres(url as string, { max: 1, onnotice: () => {} })
const createdRoles: string[] = []
let created = false

try {
  // F1: the server must answer on loopback (or a Unix socket) BEFORE any DDL runs.
  const addr = await conn.unsafe("select inet_server_addr()::text as a")
  if (!isLoopbackServerAddr(addr[0]?.a ?? null)) throw new Error("refused: the server address is not loopback")

  // N3: refuse if anything this check would create already exists.
  const existing = await conn.unsafe(
    `select tablename as name from pg_tables where schemaname = 'public' and tablename = any($1::text[])
     union all select proname from pg_proc join pg_namespace n on n.oid = pronamespace where nspname = 'public' and proname = 'dpdp_signin_prune'`,
    [OWNED_TABLES] as never,
  )
  if (existing.length > 0) throw new Error(`refused: these already exist in public and this check would not touch them: ${existing.map((r) => r.name).join(", ")}`)

  // N4: the anon and authenticated roles that the revoke lines name. Created only if missing; dropped again only if created here.
  for (const role of ["anon", "authenticated"]) {
    const has = await conn.unsafe("select 1 from pg_roles where rolname = $1", [role] as never)
    if (has.length === 0) {
      await conn.unsafe(`create role ${role} nologin`)
      createdRoles.push(role)
    }
  }

  // Create the tables (0001, 0002) and the prune function (0003) in public, exactly as written, revoke lines included.
  created = true
  for (const f of ["../../db/console/0001_console_roles.sql", "../../db/console/0002_console_signin_tables.sql", "../../db/console/0003_console_signin_prune.sql"]) {
    await conn.unsafe(readFileSync(new URL(f, import.meta.url), "utf8"))
  }

  const sql = postgres(url as string, { max: 40, onnotice: () => {} })
  const pg = sqlClientFromPg(sql as never)
  try {
    const store = createSigninStore(pg, { requestLimit: 5, requestWindowMs: 900_000, now: () => NOW })

    // 1. Parallel claims.
    const results = await Promise.all(Array.from({ length: 30 }, () => store.claimKeySlot("ip:parallel", NOW, 20, 900_000)))
    check("30 parallel claims: exactly 20 succeed", results.filter((r) => r.ok).length === 20)

    // 2. Role rule (the code's rule: BYPASSRLS only).
    const role = await sql.unsafe("select rolbypassrls from pg_roles where rolname = current_user")
    check("connecting role has BYPASSRLS", role[0]?.rolbypassrls === true)

    // 3 and 4. Seed rows at known ages, run the SQL function the way pg_cron will, then count what is left.
    await sql.unsafe(`insert into public.console_signin_requests (address_key, at_ms) values ('req-old', ${NOW - 2 * DAY}), ('req-new', ${NOW - 3600_000})`)
    await sql.unsafe(`insert into public.console_signin_failures (address_key, at_ms) values ('fail-old', ${NOW - 2 * DAY}), ('fail-new', ${NOW - 3600_000})`)
    await sql.unsafe(`insert into public.console_signin_links (id, address_key, exact_address, token_hash, issued_at_ms, used) values ('link-old', 'k', 'a@example.com', 'h-old', ${NOW - 200 * DAY}, false), ('link-new', 'k', 'a@example.com', 'h-new', ${NOW - 100 * DAY}, false)`)
    await sql.unsafe(`insert into public.console_audit_events (kind, actor, at_ms) values ('x', 'a', ${NOW - 200 * DAY}), ('y', 'a', ${NOW - 100 * DAY})`)
    await sql.unsafe("select public.dpdp_signin_prune()")

    const left = async (table: string, col: string) => (await sql.unsafe(`select ${col} as v from public.${table}`)).map((r) => String(r.v))
    const reqs = await left("console_signin_requests", "address_key")
    const fails = await left("console_signin_failures", "address_key")
    check(
      "dpdp_signin_prune, 1-day window: rows 2 days old are deleted and rows 1 hour old are kept",
      !reqs.includes("req-old") && reqs.includes("req-new") && !fails.includes("fail-old") && fails.includes("fail-new"),
    )
    const links = await left("console_signin_links", "id")
    const audit = await left("console_audit_events", "kind")
    check(
      "dpdp_signin_prune, 180-day window: rows 200 days old are deleted and rows 100 days old are kept",
      !links.includes("link-old") && links.includes("link-new") && !audit.includes("x") && audit.includes("y"),
    )
  } finally {
    await sql.end()
  }
} finally {
  // Clean up only what this run created (the precheck refused anything that already existed). A failed drop is REPORTED and
  // makes the run fail; it is never swallowed, because a leftover function or role would change the next run.
  const cleanupErrors: string[] = []
  const drop = async (statement: string): Promise<void> => {
    try {
      await conn.unsafe(statement)
    } catch (e) {
      cleanupErrors.push(`${statement}: ${(e as Error).message}`)
    }
  }
  if (created) {
    await drop("drop function if exists public.dpdp_signin_prune()")
    for (const t of OWNED_TABLES) await drop(`drop table if exists public.${t} cascade`)
  }
  for (const role of createdRoles) await drop(`drop role if exists ${role}`)
  await conn.end()
  for (const line of cleanupErrors) console.log(`FAIL cleanup: ${line}`)
  if (cleanupErrors.length > 0) failed++
}
console.log(failed === 0 ? "ALL CHECKS PASSED" : `${failed} CHECK(S) FAILED`)
process.exit(failed === 0 ? 0 : 1)
