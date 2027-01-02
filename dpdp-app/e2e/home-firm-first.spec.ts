import { test, expect } from "@playwright/test"
import { HERO_TITLE } from "../src/lib/home-copy.mjs"
import { ORG_DIRECT_ENABLED } from "../src/lib/org-direct.mjs"

// The firm-first home page (owner order, 24 Nov 2026), mock mode, by accessible names only.
// Needs the built site: VITE_MOCK=1 bun run build && bunx playwright test e2e/home-firm-first.spec.ts

test.describe("home page: firm first", () => {
  test("the central message, Discover / Decide / Do, and the two hero buttons", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByRole("heading", { level: 1, name: HERO_TITLE, exact: true })).toBeVisible()
    await expect(page.getByText("DPDP is more than an IT job. It is regular data hygiene", { exact: false })).toBeVisible()
    for (const w of ["Discover", "Decide", "Do"]) await expect(page.getByRole("listitem").filter({ hasText: w }).first()).toBeVisible()
    await expect(page.getByText("It is not a one-time job. It is weekly work.")).toBeVisible()
    const become = page.getByRole("link", { name: "Add DPDP to your existing practice", exact: true }).first()
    await expect(become).toHaveAttribute("href", "/dpdp-firm/")
    await expect(page.getByRole("link", { name: "Terms of Service", exact: true }).first()).toHaveAttribute("href", "/terms/")
    await expect(page.getByRole("checkbox")).toHaveCount(0)
  })

  test("the organisation door is hidden: no link on the home page", async ({ page }) => {
    test.skip(ORG_DIRECT_ENABLED, "organisation-direct is switched on")
    await page.goto("/")
    await expect(page.locator('a[href="/dpdp-institution/"]')).toHaveCount(0)
    // The redirect from /dpdp-institution/ to /partner/ lives in public/_redirects, which the host applies but "vite preview" does not;
    // src/lib/org-direct.test.ts and src/lib/redirects.test.ts check that file.
  })
})
