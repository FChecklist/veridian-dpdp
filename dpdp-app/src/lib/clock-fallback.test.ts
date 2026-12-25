/// <reference types="bun-types" />
// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003. The mail function reads the second clock list and falls back to the first one.
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const src = readFileSync(join(import.meta.dir, "../../../supabase/functions/dpdp-monday-email/index.ts"), "utf8")
const sql = readFileSync(join(import.meta.dir, "../../../db/pending-migrations/0798_dpdp_points_records.sql"), "utf8")

test("the function asks for the second list first and only a missing function falls back", () => {
  expect(src.indexOf('"dpdp_timer_legal_clocks_v2"')).toBeLessThan(src.indexOf('"dpdp_timer_legal_clocks", args'))
  expect(src).toContain("PGRST202")
})
test("the migration leaves the first clock list alone", () => {
  expect(sql).not.toContain("function dpdp.legal_clocks(")
})
