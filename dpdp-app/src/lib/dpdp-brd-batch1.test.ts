// Project: DPDP (P07)   Version: 0.4.0   Change ID: CHG-DPDP-20261221-001   Date: 2026-12-21
// Purpose: tests for BRD batch 1 (see CHANGELOG 0.4.0). Covers:
//   item 3  grievance officer target: 30 days when the caller gives no date (pure helper, the logRequest wiring, the offline mock)
//   item 1  consent link token stored as a hash (guards on db/pending-migrations/0765 and its down file)
//   item 2  grievance officer designation column (guards on 0766)
//   item 4  Monday digest 09:00 IST proposal (guards on 0767; the file must say DO NOT APPLY and must move the retries too)
// Nothing here runs SQL. The SQL is checked as text only, and the real Postgres behaviour is still unverified (see the PR).
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { logRequest } from "./api"
import type { IcpMockHost } from "./icp-mock"
import { icpRpc } from "./icp-mock"
import { GRIEVANCE_OFFICER_TARGET_DAYS, grievanceOfficerDueOn } from "./icp-prove"

// The repo root is three folders above this file (dpdp-app/src/lib).
const REPO = join(import.meta.dir, "..", "..", "..")
const PENDING = join(REPO, "db", "pending-migrations")
const read = (rel: string) => readFileSync(join(REPO, rel), "utf8")
const pending = (name: string) => readFileSync(join(PENDING, name), "utf8")
const downOf = (name: string) => name.replace(/\.sql$/, ".down.sql")

describe("BRD batch 1, item 3: grievance officer target is 30 days when the caller gives no date", () => {
  test("the target constant is 30 days (an internal target, not the 90-day statutory clock)", () => {
    expect(GRIEVANCE_OFFICER_TARGET_DAYS).toBe(30)
  })

  test("no date given: the arrival date plus 30 days", () => {
    expect(grievanceOfficerDueOn("2026-11-10")).toBe("2026-12-10")
    expect(grievanceOfficerDueOn("2026-11-10", null)).toBe("2026-12-10")
    expect(grievanceOfficerDueOn("2026-11-10", "")).toBe("2026-12-10")
  })

  test("the 30 days roll over the month and the year", () => {
    expect(grievanceOfficerDueOn("2026-12-15")).toBe("2027-01-14")
    expect(grievanceOfficerDueOn("2026-01-31")).toBe("2026-03-02") // 2026 is not a leap year
  })

  test("the 30 days cross 29 February in a leap year", () => {
    expect(grievanceOfficerDueOn("2028-02-15")).toBe("2028-03-16")
  })

  test("a date the caller gives is kept as it is", () => {
    expect(grievanceOfficerDueOn("2026-11-10", "2026-11-20")).toBe("2026-11-20")
  })

  test("a malformed date throws, so a typo never silently gets the default", () => {
    expect(() => grievanceOfficerDueOn("2026-11-10", "10/12/2026")).toThrow(RangeError)
    expect(() => grievanceOfficerDueOn("10-11-2026")).toThrow(RangeError)
  })

  test("logRequest sends a grievance with the officer target date (default: 30 days after receivedOn)", async () => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
    const client = {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args })
        return { data: { ref: "GR-1", dueOn: "2026-02-08" }, error: null }
      },
    }
    const out = await logRequest(client as unknown as Parameters<typeof logRequest>[0], "org-1", { type: "grievance", receivedOn: "2026-01-09", summary: "Fee receipt missing" })
    expect(out).toEqual({ ref: "GR-1", dueOn: "2026-02-08" })
    expect(calls[0]?.fn).toBe("dpdp_icp_request_log")
    expect((calls[0]?.args.p as { officerDueOn?: string }).officerDueOn).toBe("2026-02-08")
  })

  test("logRequest keeps a date the caller gives for a grievance", async () => {
    const calls: Array<Record<string, unknown>> = []
    const client = { rpc: async (_fn: string, args: Record<string, unknown>) => { calls.push(args); return { data: { ref: "GR-2", dueOn: "x" }, error: null } } }
    await logRequest(client as unknown as Parameters<typeof logRequest>[0], "org-1", { type: "grievance", receivedOn: "2026-01-09", summary: "Late reply", officerDueOn: "2026-01-20" })
    expect((calls[0]?.p as { officerDueOn?: string }).officerDueOn).toBe("2026-01-20")
  })

  test("logRequest does not add an officer date to a plain access request", async () => {
    const calls: Array<Record<string, unknown>> = []
    const client = { rpc: async (_fn: string, args: Record<string, unknown>) => { calls.push(args); return { data: { ref: "RR-1", dueOn: "x" }, error: null } } }
    await logRequest(client as unknown as Parameters<typeof logRequest>[0], "org-1", { type: "access", receivedOn: "2026-01-09" })
    expect("officerDueOn" in (calls[0]?.p as object)).toBe(false)
  })

  test("the offline mock returns the officer date for a grievance and refuses a malformed one", () => {
    const events: string[] = []
    const h: IcpMockHost & { events: string[] } = { product: "institution", rows: [], eventsThisWeek: 0, events, log: (k) => { events.push(k) } }
    const now = new Date("2026-11-11T10:00:00Z")
    const ok = icpRpc(h, "dpdp_icp_request_log", { p: { type: "grievance", receivedOn: "2026-11-10", summary: "Fee receipt not received" } }, true, now)!
    expect(ok.error).toBeNull()
    expect((ok.data as { officerDueOn?: string }).officerDueOn).toBe("2026-12-10")
    expect((ok.data as { dueOn: string }).dueOn).toBe("2027-02-08") // the 90-day statutory date is unchanged (10 Nov 2026 + 90 days)
    const bad = icpRpc(h, "dpdp_icp_request_log", { p: { type: "grievance", receivedOn: "2026-11-10", summary: "Fee receipt", officerDueOn: "nope" } }, true, now)!
    expect(bad.error?.code).toBe("22023")
  })
})

describe("BRD batch 1, item 1: the consent link token is stored as a hash (0765)", () => {
  const FORWARD = "0765_dpdp_consent_token_hash.sql"
  const DOWN = downOf(FORWARD)

  test("the hash rule is the same one email links use (0606 dpdp.email_token_hash)", () => {
    const rule = "select encode(sha256(convert_to(coalesce(p_raw, ''), 'UTF8')), 'hex')"
    expect(read("db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql")).toContain(rule)
    expect(pending(FORWARD)).toContain(rule)
  })

  test("the forward file defines the hash function, the new column and a unique index on it", () => {
    const sql = pending(FORWARD)
    expect(sql).toContain("create or replace function dpdp.token_sha256(p_raw text)")
    expect(sql).toContain("alter table dpdp.consent_token add column if not exists token_hash text;")
    expect(sql).toContain("create unique index if not exists consent_token_token_hash_unique on dpdp.consent_token (token_hash);")
    expect(sql).toContain("set token_hash = dpdp.token_sha256(token)")
  })

  test("both readers that looked a link up by the plain token now look it up by hash, and no plain-token lookup is left in the file", () => {
    const sql = pending(FORWARD)
    const hashLookups = sql.match(/t\.token_hash = dpdp\.token_sha256\(coalesce\(p_token, ''\)\)/g) ?? []
    expect(hashLookups.length).toBe(2)
    expect(sql).toContain("create or replace function public.dpdp_parent_consent_preview(p_token text)")
    expect(sql).toContain("create or replace function public.dpdp_parent_consent(p_token text, p_answer text)")
    expect(sql).not.toContain("t.token = coalesce(p_token")
  })

  test("the single-answer reader keeps its single-use check (acted_at)", () => {
    expect(pending(FORWARD)).toContain("if v_t.acted_at is not null then")
  })

  test("the readers from 0752 already use token_hash; this batch does not touch them", () => {
    expect(read("db/reference-migrations-from-compliance-tracker/0752_dpdp_own_rights.sql")).toContain("t.token_hash = dpdp.token_sha256(coalesce(p_token, ''))")
  })

  test("the down file puts the two plain-token readers back and does not drop the hash column (0752 needs it)", () => {
    const down = readFileSync(join(PENDING, "down", DOWN), "utf8")
    const plainLookups = down.match(/t\.token = coalesce\(p_token, ''\)/g) ?? []
    expect(plainLookups.length).toBe(2)
    expect(down).not.toMatch(/drop column/i)
    expect(down).not.toMatch(/drop function/i)
  })
})

describe("BRD batch 1, item 2: grievance officer designation (0766)", () => {
  test("the forward file adds an optional designation column with a 2 to 120 character rule", () => {
    const sql = pending("0766_dpdp_grievance_officer_designation.sql")
    expect(sql).toContain("alter table dpdp.grievance_officer add column if not exists designation text;")
    expect(sql).toContain("char_length(designation) between 2 and 120")
  })

  test("the down file removes only the designation column and its rule", () => {
    const down = readFileSync(join(PENDING, "down", "0766_dpdp_grievance_officer_designation.down.sql"), "utf8")
    expect(down).toContain("drop column if exists designation")
    expect(down).toContain("drop constraint if exists grievance_officer_designation_length")
    expect(down).not.toMatch(/drop table/i)
  })
})

describe("BRD batch 1, item 4: Monday digest just after 09:00 IST, proposal only (0767)", () => {
  const FORWARD = "0767_dpdp_monday_digest_0900_ist.sql"

  test("the file says it is a proposal and must not be applied", () => {
    expect(pending(FORWARD)).toContain("DO NOT APPLY")
  })

  test("the digest moves to 03:35 UTC Monday (09:05 IST) and the retries move with it", () => {
    const sql = pending(FORWARD)
    expect(sql).toContain("schedule := '35 3 * * 1'")
    expect(sql).toContain("jobname = 'dpdp-monday-digest'")
    expect(sql).toContain("schedule := '30 4,6,9 * * 1'")
    expect(sql).toContain("jobname = 'dpdp-monday-retry'")
  })

  test("the down file puts the digest back at 00:30 UTC (06:00 IST) and the retries back at 01:30, 03:30 and 06:30 UTC", () => {
    const down = readFileSync(join(PENDING, "down", "0767_dpdp_monday_digest_0900_ist.down.sql"), "utf8")
    expect(down).toContain("schedule := '30 0 * * 1'")
    expect(down).toContain("schedule := '30 1,3,6 * * 1'")
  })

  test("the old schedule in 0606 is still the one this proposal moves from", () => {
    expect(read("db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql")).toContain("'dpdp-monday-digest',\n  '30 0 * * 1',")
    expect(read("db/reference-migrations-from-compliance-tracker/0654_dpdp_wo015_digest_indexes_self_signup.sql")).toContain("'30 1,3,6 * * 1',")
  })
})

describe("migration folder hygiene (db/pending-migrations)", () => {
  const forward = readdirSync(PENDING).filter((f) => f.endsWith(".sql")).sort()
  // Steps from 0802 on are covered by db/tests/run-chain.sh, which picks them up by number.
  const listed = (files: string[]) => files.filter((f) => f.slice(0, 4) < "0802")

  test("the folder holds PR 55's 0764 and 0768 plus this batch's 0765 to 0767 and the fix-round-2 file 0769, in order, no gaps", () => {
    expect(listed(forward)).toEqual([
      "0764_dpdp_invite_pending_approval.sql",
      "0765_dpdp_consent_token_hash.sql",
      "0766_dpdp_grievance_officer_designation.sql",
      "0767_dpdp_monday_digest_0900_ist.sql",
      "0768_dpdp_membership_app_runtime_no_write.sql",
      "0769_dpdp_grievance_officer_target_30_days.sql", "0770_dpdp_event_append_only.sql", "0771_dpdp_events_without_email.sql", "0772_dpdp_owner_invite_state.sql", "0773_dpdp_contact_kind.sql", "0774_dpdp_icp_starter_at_creation.sql", "0775_dpdp_recipient_groups.sql", "0776_dpdp_policy_text.sql", "0777_dpdp_save_officer.sql", "0778_dpdp_public_page.sql", "0779_dpdp_icp_item_answer.sql", "0780_dpdp_answer_link.sql", "0781_dpdp_my_clients_pending_since.sql", "0782_dpdp_decision_record.sql", "0783_dpdp_decision_email.sql", "0784_dpdp_own_history.sql", "0785_dpdp_answer_undo.sql", "0786_dpdp_email_log.sql", "0787_dpdp_reply_14_days.sql", "0790_dpdp_public_page_approval.sql", "0793_dpdp_icp_starter_all_12.sql", "0795_dpdp_officer_appointment_choice.sql", "0797_dpdp_plain_wording.sql", "0798_dpdp_points_records.sql", "0799_dpdp_requests_consent_notice.sql", "0800_dpdp_offboarding_followup.sql",
    ])
  })

  test("every forward migration has a down file of the same name", () => {
    for (const f of forward) expect(existsSync(join(PENDING, "down", downOf(f))), downOf(f)).toBe(true)
  })

  // Batch 1's own files (0765 to 0767) must also stop on the first error. 0764 and 0768 come from
  // other PRs and are not edited here; for them the test still requires begin and commit.
  const batch1 = forward.filter((f) => /^076[567]_/.test(f))

  test("every forward and down file runs in one transaction", () => {
    const files = [...forward.map((f) => join(PENDING, f)), ...forward.map((f) => join(PENDING, "down", downOf(f)))]
    for (const path of files) {
      const sql = readFileSync(path, "utf8")
      expect(sql, path).toMatch(/^begin;$/m)
      expect(sql, path).toMatch(/^commit;$/m)
    }
  })

  test("batch 1 forward and down files stop on the first error", () => {
    expect(batch1.length).toBe(3)
    const files = [...batch1.map((f) => join(PENDING, f)), ...batch1.map((f) => join(PENDING, "down", downOf(f)))]
    for (const path of files) expect(readFileSync(path, "utf8"), path).toContain("\\set ON_ERROR_STOP on")
  })
})

describe("fix round 2 (audit PR 59): server-side 30 days, hash-only token, no e-mail in events, stop on first error", () => {
  test("M2 client: a given officer date more than 30 days after arrival is refused, exactly 30 days is kept", () => {
    expect(grievanceOfficerDueOn("2026-11-10", "2026-12-10")).toBe("2026-12-10")
    expect(() => grievanceOfficerDueOn("2026-11-10", "2026-12-11")).toThrow(RangeError)
    expect(() => grievanceOfficerDueOn("2026-11-10", "2027-12-31")).toThrow(RangeError)
  })

  test("M2 client: logRequest never sends a grievance with a longer period", async () => {
    const calls: Array<Record<string, unknown>> = []
    const client = { rpc: async (_fn: string, args: Record<string, unknown>) => { calls.push(args); return { data: { ref: "GR-3", dueOn: "x" }, error: null } } }
    await expect(
      logRequest(client as unknown as Parameters<typeof logRequest>[0], "org-1", { type: "grievance", receivedOn: "2026-01-09", summary: "Late reply", officerDueOn: "2027-12-31" }),
    ).rejects.toThrow(RangeError)
    expect(calls.length).toBe(0)
  })

  test("M2 mock: the offline server refuses an officer date more than 30 days out", () => {
    const events: string[] = []
    const h: IcpMockHost & { events: string[] } = { product: "institution", rows: [], eventsThisWeek: 0, events, log: (k) => { events.push(k) } }
    const now = new Date("2026-11-11T10:00:00Z")
    const bad = icpRpc(h, "dpdp_icp_request_log", { p: { type: "grievance", receivedOn: "2026-11-10", summary: "Fee receipt", officerDueOn: "2027-12-31" } }, true, now)!
    expect(bad.error?.code).toBe("22023")
  })

  test("M2 database: 0769 sets officer_target_at from received_at + 30 days in a trigger, on insert and on update", () => {
    const sql = pending("0769_dpdp_grievance_officer_target_30_days.sql")
    expect(sql).toContain("new.received_at + interval '30 days'")
    expect(sql).toContain("before insert or update of received_at, officer_target_at on dpdp.grievance")
    expect(sql).not.toMatch(/officer_due_at\s*:?=/) // the 90-day statutory date is not touched
  })

  test("M1: 0765 clears the plain token and a trigger keeps it from being stored again", () => {
    const sql = pending("0765_dpdp_consent_token_hash.sql")
    expect(sql).toContain("alter column token drop not null")
    expect(sql).toContain("update dpdp.consent_token set token = null where token is not null;")
    expect(sql).toContain("new.token_hash := dpdp.token_sha256(new.token);")
    expect(sql).toContain("new.token := null;")
    expect(sql).toContain("before insert or update on dpdp.consent_token")
    expect(sql).not.toContain("Nothing here clears the plain token")
  })

  test("M3: no event written by 0764 carries an e-mail address (the event table is hash-chained and cannot be rewritten at erasure)", () => {
    const sql = pending("0764_dpdp_invite_pending_approval.sql")
    const calls = sql.match(/dpdp__append_event\([^;]*;/g) ?? []
    expect(calls.length).toBeGreaterThanOrEqual(9)
    for (const c of calls) expect(c, c).not.toMatch(/v_email|v_owner_email|v_target_email|primary_email|v_label\s*\|\||v_owner\s*\|\|/)
    // v_label is now a fixed role label, never read from dpdp.identity
    expect(sql).not.toMatch(/select i\.primary_email into v_label/)
  })

  test("minor: every forward file, including 0764 and 0768, sets ON_ERROR_STOP like its down file", () => {
    const forward = readdirSync(PENDING).filter((f) => f.endsWith(".sql")).sort()
    expect(forward.filter((f) => f.slice(0, 4) < "0802").length).toBe(31) // 0764-0787, 0790, 0793, 0795, 0797, 0798, 0799, 0800
    for (const f of forward) {
      expect(pending(f), f).toContain("\\set ON_ERROR_STOP on")
      // the setting must come before the transaction starts
      const sql = pending(f)
      expect(sql.indexOf("\\set ON_ERROR_STOP on"), f).toBeLessThan(sql.search(/^begin;$/m))
    }
  })
})

describe("version 0.5.0 is pinned the same everywhere", () => {
  test("package.json and public/version.json say 0.5.0", () => {
    expect(JSON.parse(read("dpdp-app/package.json")).version).toBe("0.5.0")
    expect(JSON.parse(read("dpdp-app/public/version.json")).version).toBe("0.5.0")
  })
})
