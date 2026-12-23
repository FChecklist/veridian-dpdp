/// <reference types="bun-types" />
// Project P07 (DPDP). DPDP-100 step DPDP-017, 2026-12-23.
// Why this file exists: docs/dpdp-100-evidence/brd-batch1-test-map.txt says, for every check in dpdp-brd-batch1.test.ts, whether the claim is also run on
// a database ("database-run") or not ("text-only"). If someone adds, renames or removes a check in that file and forgets the map, this test fails, so the
// map cannot quietly go out of date. It reads two text files and runs no SQL.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const REPO = join(import.meta.dir, "..", "..", "..")
const source = readFileSync(join(import.meta.dir, "dpdp-brd-batch1.test.ts"), "utf8").split("\n")
const mapText = readFileSync(join(REPO, "docs", "dpdp-100-evidence", "brd-batch1-test-map.txt"), "utf8")
const mapLines = mapText.split("\n")
const rows = mapLines.filter((l) => /^\d+ \| /.test(l)).map((l) => l.split(" | "))

describe("DPDP-017: the BRD batch 1 test map matches the test file", () => {
  test("the map has one row for every line that the plain grep for it( or test( finds in the test file", () => {
    const grepCount = source.filter((l) => l.includes("it(") || l.includes("test(")).length
    expect(rows.length).toBe(grepCount)
  })

  test("the map has no blank line", () => {
    expect(mapLines.slice(0, -1).filter((l) => l.trim() === "")).toEqual([])
  })

  test("every real test( call has exactly one row with its line number and its exact name, and the one other row is marked not-a-check", () => {
    const calls: Array<[number, string]> = []
    source.forEach((l, i) => {
      const m = l.match(/^\s*(?:it|test)\("((?:[^"\\]|\\.)*)"/)
      if (m) calls.push([i + 1, m[1]!])
    })
    expect(calls.length).toBe(34)
    for (const [line, name] of calls) {
      const hit = rows.filter((r) => r[1] === String(line))
      expect(hit.length, `line ${line}`).toBe(1)
      expect(hit[0]![2], `line ${line}`).toBe(name)
    }
    const extra = rows.filter((r) => !calls.some(([line]) => String(line) === r[1]))
    expect(extra.length).toBe(1)
    expect(extra[0]![3]).toBe("not-a-check")
  })

  test("every real check is marked database-run or text-only, and a database-run row names a file under db/tests", () => {
    for (const r of rows) {
      if (r[3] === "not-a-check") continue
      expect(["database-run", "text-only"], `row ${r[0]}`).toContain(r[3]!)
      if (r[3] === "database-run") expect(r[5], `row ${r[0]}`).toMatch(/db\/tests\/[\w.]+\.sql/)
    }
  })

  test("every db/tests file that a database-run row names exists", () => {
    for (const r of rows) {
      if (r[3] !== "database-run") continue
      for (const f of r[5]!.match(/db\/tests\/[\w.]+\.sql/g) ?? []) expect(readFileSync(join(REPO, f), "utf8").length, f).toBeGreaterThan(0)
    }
  })

  test("the totals written in the map header are the totals of the rows", () => {
    const real = rows.filter((r) => r[3] !== "not-a-check")
    const d = real.filter((r) => r[3] === "database-run").length
    const t = real.filter((r) => r[3] === "text-only").length
    expect(mapText).toContain(`34 real checks (test( calls). Database-run: ${d}. Text-only: ${t}.`)
    expect(d + t).toBe(34)
  })
})
