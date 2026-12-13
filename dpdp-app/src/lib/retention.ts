// Retention rules as PURE functions (P07 builder work, console plan steps 39-42 and 68). Project: P07 (DPDP).
// Version: unreleased (set at release by the coordinator). Change ID: CHG-P07-20261213-RETENTION. Date: 2026-12-13.
// Plain English: these functions say WHICH records are past their keep period. They do not delete anything: no database,
// no mail, no timers. The keep period is an OWNER decision (console plan step 67), so it is a required argument here and
// there is NO default. Until the owner sets it, nothing can be called without a value.
export type RetentionRecord = { id: string; createdAtMs: number }

/** The moment a record becomes due: created time plus the keep period in days. */
export function dueAtMs(createdAtMs: number, periodDays: number): number {
  if (!Number.isInteger(createdAtMs) || createdAtMs <= 0) throw new Error("createdAtMs must be a positive whole number")
  if (!Number.isInteger(periodDays) || periodDays < 1) throw new Error("periodDays must be a whole number of days, at least 1")
  return createdAtMs + periodDays * 24 * 60 * 60 * 1000
}

/** True when the record has reached its due moment. Due exactly at the due moment, not one millisecond before. */
export function isDue(rec: RetentionRecord, nowMs: number, periodDays: number): boolean {
  if (!Number.isInteger(nowMs) || nowMs <= 0) throw new Error("nowMs must be a positive whole number")
  return nowMs >= dueAtMs(rec.createdAtMs, periodDays)
}

/** The records that are due now, in the order given. A pure filter: it returns a list, it deletes nothing. */
export function dueRecords(records: readonly RetentionRecord[], nowMs: number, periodDays: number): RetentionRecord[] {
  return records.filter((r) => isDue(r, nowMs, periodDays))
}
