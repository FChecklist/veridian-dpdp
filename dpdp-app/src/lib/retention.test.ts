// Retention pure functions (P07). Tests first. No deletion happens here: the tests check which records are due.
import { describe, expect, test } from "bun:test"
import { dueAtMs, dueRecords, isDue } from "./retention"

const DAY = 24 * 60 * 60 * 1000
const T0 = 1_700_000_000_000

describe("keep period is required and checked", () => {
  test("a missing, zero, negative or fractional period is refused", () => {
    expect(() => dueAtMs(T0, undefined as unknown as number)).toThrow()
    expect(() => dueAtMs(T0, 0)).toThrow()
    expect(() => dueAtMs(T0, -3)).toThrow()
    expect(() => dueAtMs(T0, 2.5)).toThrow()
  })
  test("a bad created or now time is refused", () => {
    expect(() => dueAtMs(0, 30)).toThrow()
    expect(() => isDue({ id: "a", createdAtMs: T0 }, 0, 30)).toThrow()
  })
})

describe("due moment", () => {
  test("the due moment is created time plus the period in days", () => {
    expect(dueAtMs(T0, 30)).toBe(T0 + 30 * DAY)
  })
  test("due exactly at the due moment, not one millisecond before", () => {
    const rec = { id: "a", createdAtMs: T0 }
    expect(isDue(rec, T0 + 30 * DAY - 1, 30)).toBe(false)
    expect(isDue(rec, T0 + 30 * DAY, 30)).toBe(true)
  })
})

describe("refusals that must hold even for an empty list", () => {
  test("dueRecords refuses a bad keep period or time, even with no records", () => {
    expect(() => dueRecords([], T0, 0)).toThrow()
    expect(() => dueRecords([], T0, -3)).toThrow()
    expect(() => dueRecords([], T0, undefined as unknown as number)).toThrow()
    expect(() => dueRecords([], 0, 30)).toThrow()
  })
  test("a period above the 100-year cap is refused", () => {
    expect(() => dueAtMs(T0, 36501)).toThrow()
    expect(() => isDue({ id: "a", createdAtMs: T0 }, T0, 1e9)).toThrow()
  })
  test("isDue and dueRecords refuse 2.5 days", () => {
    expect(() => isDue({ id: "a", createdAtMs: T0 }, T0, 2.5)).toThrow()
    expect(() => dueRecords([{ id: "a", createdAtMs: T0 }], T0, 2.5)).toThrow()
  })
})

describe("the due list", () => {
  test("only the records past their period are returned, in the order given", () => {
    const recs = [
      { id: "old", createdAtMs: T0 },
      { id: "new", createdAtMs: T0 + 29 * DAY },
      { id: "older", createdAtMs: T0 - 5 * DAY },
    ]
    expect(dueRecords(recs, T0 + 30 * DAY, 30).map((r) => r.id)).toEqual(["old", "older"])
  })
  test("the function is pure: the input list is not changed", () => {
    const recs = [{ id: "old", createdAtMs: T0 }]
    dueRecords(recs, T0 + 365 * DAY, 30)
    expect(recs).toEqual([{ id: "old", createdAtMs: T0 }])
  })
})
