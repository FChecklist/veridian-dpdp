// Project DPDP. Date 2026-12-30. Purpose: the optional human check, off and on. The key is Cloudflare's published test key; no network is used.
import { afterEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { HUMAN_CHECK_FAILED, humanCheckOptions } from "./human-check"

const KEY = "1x00000000000000000000AA"
const g = globalThis as unknown as { window?: unknown; document?: unknown }
const before = { window: g.window, document: g.document }
afterEach(() => { g.window = before.window; g.document = before.document })

function page(render: (opts: { callback(t: string): void; "error-callback"(): void }) => void) {
  g.document = { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} }, head: { appendChild() {} } }
  g.window = { turnstile: { render: (_box: unknown, opts: never) => { render(opts); return "w1" }, remove() {} } }
}

describe("optional human check", () => {
  test("off: nothing is added to the request and the page is not touched", async () => {
    g.document = undefined
    expect(await humanCheckOptions("")).toEqual({})
  })
  test("on: a late box is waited for and its token is sent", async () => {
    page((o) => setTimeout(() => o.callback("tok"), 30))
    expect(await humanCheckOptions(KEY)).toEqual({ captchaToken: "tok" })
  })
  test("on: a box that fails says so in plain words", async () => {
    page((o) => setTimeout(() => o["error-callback"](), 5))
    expect(humanCheckOptions(KEY)).rejects.toThrow(HUMAN_CHECK_FAILED)
  })
  test("every place that asks Supabase for a sign-in e-mail passes the check along", () => {
    for (const f of ["../App.tsx", "../components/AuditLogPanel.tsx", "../components/ConnectPage.tsx"]) {
      const s = readFileSync(join(import.meta.dir, f), "utf8")
      expect(s.split("signInWithOtp(").length - 1).toBe(1)
      expect(s).toContain("humanCheckOptions()")
    }
  })
})
