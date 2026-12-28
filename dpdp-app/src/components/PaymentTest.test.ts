// Project DPDP, v0.6.1, CHG-DPDP-20261227-001, 27 Dec 2026. The temporary payment test page is wired up and stays out of search.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PRIVATE_PAGES, PUBLIC_PAGES } from "../lib/public-surface.mjs"

const read = (p: string) => readFileSync(join(import.meta.dir, "..", "..", p), "utf8")

describe("/paytest/", () => {
  test("is built, never indexed, and not in the public or private page lists", () => {
    expect(read("vite.config.ts")).toContain('paytest: here("paytest/index.html")')
    expect(read("paytest/index.html")).toContain('content="noindex, nofollow"')
    expect([...PUBLIC_PAGES.map((p) => p.path), ...PRIVATE_PAGES.map((p) => p.prefix)]).not.toContain("/paytest/")
  })
  test("the footer link is there while the test is on", () => {
    expect(read("index.html")).toContain('<a href="/paytest/">Payment test</a>')
  })
  test("the platform owner's panel inside the app links to it", () => {
    const panel = read("src/components/OwnerPaymentAdmin.tsx")
    expect(panel).toContain('<a href="/paytest/">Payment test (₹1 and US$ 1)</a>')
    expect(panel.indexOf("if (!isAdmin) return null")).toBeLessThan(panel.indexOf('href="/paytest/"'))
  })
})
