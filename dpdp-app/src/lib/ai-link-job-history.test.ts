/// <reference types="bun-types" />
// Project: DPDP (P07)   Change ID: CHG-DPDP-20261230-001. Migration 0807: AI link history shows the entries on a person's own jobs.
// Nothing here runs SQL; the SQL is checked as text (the real database test is db/tests/0807_dpdp_ai_link_job_history.test.sql).
import { expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
const repo = join(import.meta.dir, "../../..")
const dir = join(repo, "db/pending-migrations")
const up = readFileSync(join(dir, "0807_dpdp_ai_link_job_history.sql"), "utf8")
const down = readFileSync(join(dir, "down", "0807_dpdp_ai_link_job_history.down.sql"), "utf8")

// Cut one function out of a migration text: from its create line to the closing $$ or $function$.
const fn = (src: string, name: string) => {
  const start = src.search(new RegExp(`create or replace function ${name.replace(/\./g, "\\.")}\\(`, "i"))
  expect(start).toBeGreaterThanOrEqual(0)
  const rest = src.slice(start)
  const end = rest.search(/\n(\$\$|\$function\$);/)
  expect(end).toBeGreaterThan(0)
  return rest.slice(0, end)
}

test("migration numbers are unique and 0807 is the newest one, after 0805", () => {
  const nums = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).map((f) => f.slice(0, 4))
  expect(new Set(nums).size).toBe(nums.length)
  expect(nums.slice().sort().at(-1)).toBe("0807")
  expect(existsSync(join(dir, "0805_dpdp_price_settings.sql"))).toBe(true)
  expect(existsSync(join(dir, "down", "0807_dpdp_ai_link_job_history.down.sql"))).toBe(true)
  expect(existsSync(join(repo, "db/tests/0807_dpdp_ai_link_job_history.test.sql"))).toBe(true)
})

test("run-chain.sh picks up 0807 and its test file by name", () => {
  const chain = readFileSync(join(repo, "db/tests/run-chain.sh"), "utf8")
  expect(chain).toContain("080[2-9]_*.sql")
  expect(chain).toContain('"$here/$n.test.sql"')
})

test("both files are marked not applied, stop on the first error, and run in one transaction", () => {
  expect(up).toContain("Status: NOT APPLIED")
  for (const s of [up, down]) {
    expect(s).toContain("\\set ON_ERROR_STOP on")
    expect(s).toMatch(/^begin;$/m)
    expect(s).toMatch(/^commit;$/m)
  }
})

test("the job column is nullable, has no backfill, and the old six-argument writer is replaced by one with an optional last argument", () => {
  expect(up).toContain("alter table dpdp.event add column if not exists job_id text;")
  expect(up).not.toMatch(/update\s+dpdp\.event/i)
  expect(up).toContain("drop function if exists public.dpdp__append_event(text, text, text, text, text, text);")
  const w = fn(up, "public.dpdp__append_event")
  expect(w).toContain("p_detail text default null, p_job_id text default null")
  expect(w).toContain("pg_advisory_xact_lock")
  expect(w).toMatch(/hash, job_id\)\s+values \(.*v_hash, p_job_id\);/)
})

test("the job id is not in the hashed text, so the chain check is unchanged", () => {
  const w = fn(up, "public.dpdp__append_event")
  const canon = w.slice(w.indexOf("v_canonical :="), w.indexOf("v_hash :="))
  expect(canon).not.toMatch(/job/i)
})

test("every job writer passes the job id", () => {
  const writers = [
    "public.dpdp_mark_done", "public.dpdp_mark_not_applicable", "public.dpdp_set_due_date", "public.dpdp_assign_person",
    "public.dpdp_add_note", "public.dpdp_answer_group", "public.dpdp_confirm_ai_draft", "public.dpdp_ai_link_action",
    "public.dpdp_ai_action_undo", "dpdp.apply_email_action",
  ]
  for (const name of writers) {
    const body = fn(up, name)
    const calls = body.match(/dpdp__append_event\(/g)?.length ?? 0
    const withJob = body.match(/p_job_id => /g)?.length ?? 0
    expect(calls).toBeGreaterThan(0)
    expect(withJob).toBe(calls)
  }
  // the e-mail button writes five entries, all about the job
  expect(fn(up, "dpdp.apply_email_action").match(/p_job_id => v_o\.id/g)?.length).toBe(5)
})

test("staff and parent history is by job id only, never by a name in the text, and old rows with no job id stay out", () => {
  const hist = fn(up, "public.dpdp_ai_link_history")
  const job = fn(up, "public.dpdp_ai_link_job")
  expect(hist).toContain("ev.job_id = any(v_job_ids)")
  expect(hist).not.toContain("unnest(")
  expect(hist).not.toContain("position(")
  expect(hist).not.toContain("actor_identity_id = v_m.identity_id")
  expect(job).toContain("ev.job_id = v_o.id")
  // the name match survives only for organiser-level viewers
  expect(job).toContain("v_kind not in ('staff', 'parent') and position(")
  for (const s of [hist, job]) {
    expect(s).toContain("'doneBy'")
    expect(s).toContain("'jobState'")
  }
})

test("the who-did-it label never returns an e-mail address and no name is read from a table", () => {
  const f = fn(up, "public.dpdp__ai_event_done_by")
  expect(f).toContain("position('@' in p_label) = 0 then p_label")
  expect(f).toContain("'An owner'")
  expect(f).toContain("'A member'")
  expect(up).not.toMatch(/display_name|full_name|person_name/)
})

test("grants: the AI link functions stay service_role and app_runtime only; the helpers are not callable from a browser", () => {
  expect(up).toContain("grant execute on function public.dpdp_ai_link_job(text, text) to service_role, app_runtime;")
  expect(up).toContain("grant execute on function public.dpdp_ai_link_history(text) to service_role, app_runtime;")
  expect(up).toContain("revoke all on function public.dpdp__append_event(text, text, text, text, text, text, text) from public, anon, authenticated;")
  expect(up).toContain("revoke all on function public.dpdp__ai_event_done_by(text, text, text) from public, anon, authenticated;")
})

test("the down file restores the six-argument writer, the old name match, and drops the column", () => {
  expect(down).toContain("drop function if exists public.dpdp__append_event(text, text, text, text, text, text, text);")
  expect(down).toContain("p_summary text, p_detail text default null\n)")
  expect(down).toContain("unnest(v_names)")
  expect(down).toContain("alter table dpdp.event drop column if exists job_id;")
  expect(down).not.toContain("p_job_id =>")
})
