// Sign-in RETENTION PRUNE (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPRUNE. Date: 2026-12-13.
// Plain English: deletes old sign-in records. Rate-limit rows (requests and failures) are kept 1 day, because their limits
// work in minutes. Links (which hold plain e-mail addresses) and audit lines are kept 180 days (owner decision, 13 Dec 2026).
// The same rule is written as SQL in db/console/0003_console_signin_prune.sql. The owner schedules it with pg_cron (the scheduler is owner-confirmed; code search did not find one, see the runbook).
// scheduler for the DPDP jobs). This TypeScript function is for a test and for a manual run; it is not a new schedule.
// Rules: (1) the cutoff comes from the injected clock, never the system clock; (2) every delete is by age only;
// (3) a non-finite clock throws and deletes nothing; (4) the four deletes run in one transaction.
import type { SqlClient } from "./console-signin-store"

export const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000
export const SIGNIN_RETENTION_DAYS = 180
export const SIGNIN_RETENTION_MS = SIGNIN_RETENTION_DAYS * 24 * 60 * 60 * 1000

export async function pruneSigninTables(db: SqlClient, nowMs: number): Promise<void> {
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) throw new Error("prune needs a finite clock")
  const rateCutoff = nowMs - RATE_LIMIT_RETENTION_MS
  const cutoff = nowMs - SIGNIN_RETENTION_MS
  await db.tx(async (q) => {
    await q.query("DELETE FROM console_signin_requests WHERE at_ms < $1", [rateCutoff])
    await q.query("DELETE FROM console_signin_failures WHERE at_ms < $1", [rateCutoff])
    await q.query("DELETE FROM console_signin_links WHERE issued_at_ms < $1", [cutoff])
    await q.query("DELETE FROM console_audit_events WHERE at_ms < $1", [cutoff])
  })
}
