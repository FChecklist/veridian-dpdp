// DPDP-062, 063, 064, 066, 070, 072: decisions (offline mock), the two dry-run e-mails with stubs, and the Data map rows.
// The database rules themselves are asserted in db/tests/0782_0786_decisions_history.test.sql.
import { describe, expect, test } from "bun:test"
import type { IcpItem } from "./icp"
import { buildDataMap, isHttpsLink } from "./records"
import { emptyRecords, recordsRpc } from "./records-mock"

// held in a variable so tsc does not follow it
const SHARED = "../../../supabase/functions/_shared/record-mail.ts"
const item = (id: string, name: string): IcpItem => ({
  id, kind: "data_set", name, whereHeld: "Office cupboard", holderLabel: "Accounts", status: "active", source: "manual", firstSeenWeek: "2026-12-21",
  lastConfirmedWeek: null, principalType: null, children: null, purpose: null, lawfulBasis: null, sensitivity: null, retentionDays: null,
  retentionNote: null, recipients: null, agreementStatus: null, agreementRef: null, agreementOn: null, flags: [],
})

describe("decisions", () => {
  test("https only", () => {
    expect(isHttpsLink("https://files.example.test/a?b=1")).toBe(true)
    for (const bad of ["http://files.example.test", "https://", "https://a b", "https://x@files.example.test", "files.example.test"]) expect(isHttpsLink(bad), bad).toBe(false)
  })

  test("staff are refused; a decision is recorded once, shown on the line, and undone", () => {
    const st = emptyRecords()
    const items = [item("i1", "Staff files")]
    const events: string[] = []
    const run = (fn: string, args: Record<string, unknown>, canWrite = true) => recordsRpc(st, items, (k) => events.push(k), fn, args, canWrite)
    expect(run("dpdp_decision_record", { p_item_id: "i1", p_action: "delete" }, false).error?.code).toBe("42501")
    expect(run("dpdp_decision_record", { p_item_id: "i1", p_action: "move_to_link", p_link: "http://x.test" }).error?.code).toBe("22023")
    run("dpdp_decision_record", { p_item_id: "i1", p_action: "delete" })
    run("dpdp_decision_record", { p_item_id: "i1", p_action: "delete" })
    expect([items[0].disposition, st.decisions.length, items[0].status]).toEqual(["delete", 1, "active"])
    run("dpdp_decision_undo", { p_decision_id: st.decisions[0].id })
    expect([items[0].disposition, st.decisions.length]).toEqual([null, 1])
    expect(events).toEqual(["decision_recorded", "decision_undone"])
  })

  test("the Data map row joins what, who, where, what was done and the decision", () => {
    const i = { ...item("i1", "Staff files"), disposition: "delete" as const }
    const [row] = buildDataMap([i], [{ itemId: "i1", name: i.name, membershipId: "m1", holds: true, whereText: "Shared drive" }], [], [
      { id: "e1", scope: "Old staff files", trigger: "retention_ended", dueOn: "2027-01-01", state: "done", doneOn: "2026-12-24", method: null, pastDue: false, itemId: "i1" },
    ])
    expect(row).toEqual({ id: "i1", what: "Staff files", who: "Accounts · 1 said they hold it", where: "Office cupboard · Shared drive", done: "Deletion done: Old staff files", decision: "Delete" })
  })
})

describe("dry-run e-mails", () => {
  test("only allowlisted recipients reach the recorder, a second run records nothing, and the history link is the person's own page", async () => {
    const m = (await import(SHARED)) as {
      runRecordMails: (due: unknown[], record: (d: { membershipId: string }) => Promise<string>, render: (d: unknown) => unknown) => Promise<Record<string, number>>
      renderDecisionMail: (d: unknown, url: string) => { text: string }
      renderHistoryMail: (d: unknown, url: string) => { text: string }
    }
    const due = [{ membershipId: "m1", allowlisted: true }, { membershipId: "m2", allowlisted: false }]
    const seen = new Set<string>()
    const record = async (d: { membershipId: string }) => (seen.has(d.membershipId) ? "duplicate" : (seen.add(d.membershipId), "recorded"))
    const run = () => m.runRecordMails(due, record, () => ({ subject: "s", text: "t" }))
    expect(await run()).toEqual({ due: 2, recorded: 1, duplicate: 0, blocked: 1 })
    expect(await run()).toEqual({ due: 2, recorded: 0, duplicate: 1, blocked: 1 })
    expect([...seen]).toEqual(["m1"])
    expect(m.renderHistoryMail({ orgName: "Acme" }, "https://app.invalid/app/").text).toContain("https://app.invalid/app/#my-history")
    expect(m.renderDecisionMail({ orgName: "Acme", itemName: "Files", action: "delete", link: null }, "https://app.invalid/app/").text).toContain("has not deleted or moved anything")
  })
})
