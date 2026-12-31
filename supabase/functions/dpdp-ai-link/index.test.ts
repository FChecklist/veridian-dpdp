// Project: DPDP. 31 Dec 2026. Purpose: run the real entry file once. It calls two shared functions that were not imported; both call
// sites catch errors, so only the missing database calls and the logged failure showed it. Fake runtime and database, no network.
import { expect, mock, spyOn, test } from "bun:test"

test("one call through the entry file reaches the use note and the audit trail", async () => {
  const calls: string[] = []
  mock.module("npm:@supabase/supabase-js@2", () => ({
    createClient: () => ({
      rpc: async (fn: string) => {
        calls.push(fn)
        if (fn === "dpdp_ai_link_log_call") return { data: { callId: "c1", linkId: "l1", callsLastMinute: 1 }, error: null }
        if (fn === "dpdp_ai_link_note_use") return { data: { alert: false }, error: null }
        if (fn === "dpdp_audit_link_context") return { data: { found: false }, error: null }
        return { data: null, error: { code: "42501", message: "This link has expired or was revoked" } }
      },
    }),
  }))
  const g = globalThis as { Deno?: unknown }
  const before = g.Deno
  let serve: ((req: Request) => Promise<Response>) | undefined
  const env: Record<string, string> = { SUPABASE_URL: "https://x.test", SUPABASE_SERVICE_ROLE_KEY: "test-only" }
  g.Deno = { env: { get: (n: string) => env[n] }, serve: (h: typeof serve) => { serve = h } }
  const errors = spyOn(console, "error").mockImplementation(() => {})
  try {
    await import("./index.ts")
    await serve!(new Request(`https://x.test/dpdp-ai-link/${"a".repeat(64)}/context`, { headers: { "cf-connecting-ip": "192.0.2.5", "user-agent": "test-agent" } }))
    expect(calls).toContain("dpdp_ai_link_note_use")
    expect(calls).toContain("dpdp_audit_link_context")
    expect(errors.mock.calls.flat().filter((m) => /failed/.test(String(m)))).toEqual([])
  } finally {
    errors.mockRestore()
    g.Deno = before
  }
})
