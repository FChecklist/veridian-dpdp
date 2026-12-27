// Project: DPDP. 28 Dec 2026. Purpose: a requested dry run deletes and marks nothing; browser-facing calls ignore forwarded client headers.
import { describe, expect, test } from "bun:test"
import { netFromHeaders } from "../_shared/audit/writer.ts"
import { runDaily } from "./handler.ts"

const run = async (noPurge: boolean) => {
  const calls: string[] = []
  await runDaily({
    rpc: async (fn) => {
      calls.push(fn)
      if (fn === "dpdp_audit_record_heads") return { data: { heads: [] }, error: null }
      if (fn === "dpdp_audit_lifecycle_plan") return { data: { notices: [{ orgId: "o", orgName: null, rowDay: "2026-01-01", ageDays: 335, purgeOn: "2026-02-01", rows: 1, recipients: [] }], purges: [{ orgId: "o", throughDay: "2025-01-01" }] }, error: null }
      return { data: { purged: true, rows: 1 }, error: null }
    },
    send: null, appOrigin: "https://app.test", noPurge, now: () => Date.UTC(2026, 0, 1),
  })
  return calls
}

describe("dry run", () => {
  test("requested dry run: no purge, no notice mark", async () => {
    const calls = await run(true)
    expect(calls).not.toContain("dpdp_audit_purge")
    expect(calls).not.toContain("dpdp_audit_mark_notice_sent")
  })
  test("normal run without a mail key still purges", async () => expect(await run(false)).toContain("dpdp_audit_purge"))
})

describe("netFromHeaders", () => {
  const h = new Headers({ "x-dpdp-client-ip": "192.0.2.1", "cf-connecting-ip": "192.0.2.2", "x-dpdp-client-country": "XA", "cf-ipcountry": "IN" })
  test("behind the proxy the forwarded values are used", () => expect(netFromHeaders(h).ip).toBe("192.0.2.1"))
  test("called directly by a browser they are ignored", () => expect(netFromHeaders(h, false)).toMatchObject({ ip: "192.0.2.2", country: "IN" }))
})
