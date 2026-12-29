/// <reference types="bun-types" />
// Project: DPDP (P07)   Change ID: CHG-DPDP-20261229-001. Migration 0806: AI link history shows own rows for staff and parent links.
import { expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const dir = join(import.meta.dir, "../../../db/pending-migrations")
const up = readFileSync(join(dir, "0806_dpdp_ai_link_own_history.sql"), "utf8")
const down = readFileSync(join(dir, "down", "0806_dpdp_ai_link_own_history.down.sql"), "utf8")
const own = "(v_kind not in ('staff', 'parent') or ev.actor_identity_id = v_m.identity_id)"

test("both functions keep only the person's own rows for staff and parent links", () => {
  expect(up.split(own).length - 1).toBe(2)
  expect(up).not.toContain("unnest(v_names)")
})
test("signatures and grants match 0610, and the files stop on the first error in one transaction", () => {
  for (const s of [up, down]) {
    expect(s).toContain("\\set ON_ERROR_STOP on")
    expect(s).toMatch(/^begin;$/m)
    expect(s).toMatch(/^commit;$/m)
    expect(s).toContain("grant execute on function public.dpdp_ai_link_history(text) to service_role, app_runtime;")
    expect(s).toContain("grant execute on function public.dpdp_ai_link_job(text, text) to service_role, app_runtime;")
  }
})
test("the down file restores the original filters", () => {
  expect(down).not.toContain(own)
  expect(down).toContain("unnest(v_names)")
})
test("the migration follows 0805 and has a SQL test", () => {
  expect(existsSync(join(dir, "0805_dpdp_price_settings.sql"))).toBe(true)
  expect(existsSync(join(import.meta.dir, "../../../db/tests/0806_dpdp_ai_link_own_history.test.sql"))).toBe(true)
})
