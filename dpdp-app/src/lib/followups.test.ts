/// <reference types="bun-types" />
// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003. The firm's urgency order, the plain risk line, and the offline mock of migration 0798.
import { describe, expect, test } from "bun:test"
import { riskScore, riskText, type ClientRisk } from "./followups"
import { followupsRpc } from "./followups-mock"
import { icpRpc, type IcpMockHost } from "./icp-mock"

const risk = (p: Partial<ClientRisk>): ClientRisk => ({ orgId: "o", openRequests: 0, overdueRequests: 0, openBreaches: 0, overdueDeletions: 0, unsignedHelpers: 0, ...p })
const NOW = new Date("2026-11-11T10:00:00Z")
const host = (): IcpMockHost => ({ product: "firm", rows: [], eventsThisWeek: 0, log: () => {} })

describe("client urgency", () => {
  test("an open breach outranks late items, which outrank open items", () => {
    expect(riskScore(risk({ openBreaches: 1 }))).toBeGreaterThan(riskScore(risk({ overdueRequests: 3, openRequests: 3 })))
    expect(riskScore(risk({ overdueDeletions: 1 }))).toBeGreaterThan(riskScore(risk({ openRequests: 5 })))
    expect(riskText(risk({}))).toBe("Nothing open")
  })
})

describe("0798 in the offline mock", () => {
  test("a first reply is recorded once; a notice cannot be marked sent until all four parts are filled", () => {
    const h = host()
    const ref = (icpRpc(h, "dpdp_icp_request_log", { p: { type: "access" } }, true, NOW)!.data as { ref: string }).ref
    expect(followupsRpc(h, "dpdp_icp_first_reply", { p_ref: ref }, NOW)!.error).toBeNull()
    expect(followupsRpc(h, "dpdp_icp_first_reply", { p_ref: ref }, NOW)!.error?.code).toBe("P0002")
    const b = (icpRpc(h, "dpdp_icp_breach_log", { p: { description: "A drive was lost" } }, true, NOW)!.data as { id: string }).id
    expect(followupsRpc(h, "dpdp_icp_breach_notice", { p_breach_id: b, p: { consequences: "x", sentOn: "2026-11-11", sentCount: 2 } }, NOW)!.error?.message).toContain("all four")
    expect(followupsRpc(h, "dpdp_icp_breach_notice", { p_breach_id: b, p: { consequences: "a", steps: "b", personCanDo: "c", contact: "d", sentOn: "2026-11-11", sentCount: 2 } }, NOW)!.error).toBeNull()
  })
})
