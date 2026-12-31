// Project: DPDP. 31 Dec 2026. Purpose: the caps on the failed sign-in report (the one route with no sign-in), and the proof that
// forwarded address headers came from our proxy.
import { describe, expect, test } from "bun:test"
import { proxyTrusted } from "../_shared/audit/writer.ts"
import { FAILED_PER_MEMBER_DAY, FAILED_PER_SOURCE_10_MIN, handle } from "./handler.ts"

// A fake database that reports `recent` rows for any window longer than ten minutes, and counts the member look-ups.
function deps(recentInDay: number) {
  const calls: string[] = []
  const now = Date.UTC(2026, 11, 31, 12)
  return {
    calls,
    d: {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push(fn)
        if (fn === "dpdp_audit_resolve_caller") return { data: { identityId: "i1", memberships: [{ orgId: "o1" }] }, error: null }
        if (fn === "dpdp_audit_count_recent") return { data: now - Date.parse(String(args.p_since)) > 3_600_000 ? recentInDay : 0, error: null }
        return { data: { id: "r", seq: 1, rowHash: "h" }, error: null }
      },
      verifyJwt: async () => null,
      ring: async () => { throw new Error("no seal key in this test") },
      now: () => now,
      env: () => "",
    },
  }
}
const failed = (ip: string) => new Request("https://x.test/dpdp-audit/event", { method: "POST", headers: { "cf-connecting-ip": ip }, body: JSON.stringify({ type: "failed_login", email: "a@b.test" }) })

describe("failed sign-in report", () => {
  test("a member at the daily cap gets no further row, and the answer does not change", async () => {
    const { calls, d } = deps(FAILED_PER_MEMBER_DAY)
    const res = await handle(failed("192.0.2.10"), d)
    expect(res.status).toBe(202)
    // Nothing was built or written: no append and no failure note.
    expect(calls).toEqual(["dpdp_audit_resolve_caller", "dpdp_audit_count_recent", "dpdp_audit_count_recent"])
  })
  test("one source address is stopped before any look-up", async () => {
    const { calls, d } = deps(FAILED_PER_MEMBER_DAY)
    for (let i = 0; i < FAILED_PER_SOURCE_10_MIN; i++) await handle(failed("192.0.2.11"), d)
    const before = calls.length
    expect((await handle(failed("192.0.2.11"), d)).status).toBe(202)
    expect(calls.length).toBe(before)
  })
})

describe("proxyTrusted", () => {
  const key = "k".repeat(16)
  test("with no secret set, forwarded headers are believed as before", () => expect(proxyTrusted(new Headers(), "")).toBe(true))
  test("with a secret set, only a matching key is believed", () => {
    expect(proxyTrusted(new Headers({ "x-dpdp-proxy-key": key }), key)).toBe(true)
    expect(proxyTrusted(new Headers({ "x-dpdp-proxy-key": "j".repeat(16) }), key)).toBe(false)
    expect(proxyTrusted(new Headers(), key)).toBe(false)
  })
})
