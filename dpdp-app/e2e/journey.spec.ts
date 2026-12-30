/**
 * Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-003   Date: 2026-12-24
 * Purpose: plan step DPDP-083, the whole journey in a real browser, mock mode (VITE_MOCK=1), for every screen mock mode has.
 * Companion: db/tests/journey.test.sql walks the same chain through the real database functions.
 *
 * DOES NOT PROVE: any database rule, role or token (the mock stands in), any e-mail, or the Cloudflare routing of /o/<slug>.
 * The three tests are separate worlds: the mock cannot carry a client the firm adds to that client's own sign-in.
 * Publish is pressed with the public-page switch off (mock), so only the refusal is seen here; the public page is then rendered from the saved words.
 */
import { expect, test, type Page } from "@playwright/test"
import { serveClientPage } from "../src/lib/client-page"

const STORE = "dpdp-mock-state-v4"
const BOX_K2 = "I have read and agree to the Terms & Conditions and the Privacy Policy."

// Every test fails on a script error, a console error or a failed request. /api/ and /functions/ are left out: server functions that vite preview does not serve.
let errors: string[] = []
test.beforeEach(({ page }) => {
  errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()) })
  page.on("response", (r) => { if (r.status() >= 400 && !/^\/(api|functions)\//.test(new URL(r.url()).pathname)) errors.push(`${r.status()} ${new URL(r.url()).pathname}`) })
})
test.afterEach(() => expect(errors).toEqual([]))

async function signedOut(page: Page) {
  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k)!)
    s.signedInAs = null
    localStorage.setItem(k, JSON.stringify(s))
  }, STORE)
}

test("firm sign-up, first client and the queued owner invitation", async ({ page }) => {
  const email = "journey-firm@example.test"
  await page.goto("/dpdp-firm/")
  await page.getByRole("link", { name: "Start free →", exact: true }).first().click()
  await page.getByLabel("Your email", { exact: true }).fill(email)
  await page.getByRole("button", { name: "Email me a sign-in link", exact: true }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Open your professional account", exact: true })).toBeVisible({ timeout: 10_000 })
  await page.getByLabel("Firm name", { exact: true }).fill("Journey Firm")
  await page.getByLabel("Kind of firm", { exact: true }).selectOption("ca")
  await page.getByRole("checkbox", { name: BOX_K2 }).check()
  await page.getByRole("button", { name: "Open my firm account", exact: true }).click()
  await page.getByRole("button", { name: "✓ Create the list", exact: true }).click()
  await page.getByLabel("All staff", { exact: true }).fill(email)
  await page.getByRole("button", { name: "Next — check your answers", exact: true }).click()
  await page.getByRole("button", { name: "✓ Save. E-mails go with the weekly run.", exact: true }).click()

  // A new firm has no client yet: the way to add the first one must be there.
  await page.getByRole("button", { name: "🧾 My clients (0)", exact: true }).click()
  await page.getByRole("button", { name: "+ Add a client", exact: true }).click()
  await page.getByLabel("Client name", { exact: true }).fill("Journey Client Ltd")
  await page.getByLabel("Owner’s email", { exact: true }).fill("journey-owner@client.example")
  await page.getByRole("button", { name: "Add a client", exact: true }).click()
  await expect(page.getByRole("cell", { name: /^Journey Client Ltd/ })).toBeVisible()
  await expect(page.getByText("Owner invite: Not told yet: copy the message")).toBeVisible()
})

test("client owner: confirm, officer, policy, register, decision, own history, data map, dashboard, public page text", async ({ page }) => {
  await page.goto("/app/?mock=client-owner")
  await page.getByLabel("Officer name", { exact: true }).fill("Journey Officer")
  await page.getByLabel("Officer e-mail", { exact: true }).fill("officer@fixture.test")
  await expect(page.getByLabel("How was the officer appointed?")).toHaveValue("") // nothing is pre-set
  await page.getByLabel("How was the officer appointed?").selectOption("board_resolution")
  await page.getByRole("button", { name: "Save officer", exact: true }).click()
  await expect(page.getByText("Officer saved.")).toBeVisible()
  await page.getByRole("button", { name: "Looks right — confirm", exact: true }).click()
  await page.getByRole("button", { name: "Skip for now", exact: true }).click()

  const policy = "This is the journey client's own policy text."
  await page.getByLabel("Policy text", { exact: true }).fill(policy)
  await page.getByRole("button", { name: "Save policy", exact: true }).click()
  await expect(page.getByText("Saved as version 1.")).toBeVisible()
  const section = page.getByRole("region", { name: "DPDP policy" })
  await expect(section.getByText("This public page is not approved yet, so it cannot be published.")).toBeVisible()
  await section.getByRole("button", { name: "Publish public page", exact: true }).click()
  await expect(section.getByRole("status").filter({ hasText: "Public pages are not switched on yet" })).toBeVisible()
  await section.getByRole("button", { name: "Unpublish public page", exact: true }).click()
  await expect(section.getByRole("status").filter({ hasText: "The public page is not published." })).toBeVisible()

  await page.getByRole("button", { name: "Start from the library" }).click()
  await expect(page.getByRole("status").filter({ hasText: "added from the library" })).toBeVisible()
  await page.goto("/app/")
  const mine = page.getByRole("region", { name: "What do you hold?" })
  await mine.getByRole("radio", { name: "I hold some of these" }).check()
  await mine.getByRole("checkbox").nth(0).check()
  await mine.getByRole("button", { name: "Submit" }).click()
  await expect(mine.getByRole("status")).toHaveText("Your answers are saved.")
  await expect(page.getByTestId("client-dashboard").getByText("Data items held")).toBeVisible()

  await page.getByRole("button", { name: "Decide: keep a note of what to delete or move" }).click()
  const first = page.getByRole("region", { name: "Decide" }).getByRole("listitem").nth(0)
  await first.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(first).toContainText("· Delete")
  const line = (await first.getAttribute("data-decide"))!
  await page.getByRole("button", { name: "Data map", exact: true }).click()
  await expect(page.locator(`tr[data-map="${line}"]`).getByRole("cell").nth(4)).toHaveText("Delete")
  await page.getByRole("button", { name: "Your history", exact: true }).click()
  await expect(page.getByRole("region", { name: "Your history" })).toContainText("Recorded a decision")

  // The public page is a Cloudflare function that vite preview does not serve: render it with the words saved above.
  const saved = await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k)!)
    return { policy: (Object.values(s.policies)[0] as Array<{ text: string; savedOn: string }>)[0], officer: Object.values(s.officers)[0] as { name: string; email: string; designation: string | null } }
  }, STORE)
  const res = await serveClientPage(new Request("https://example.test/o/journey"), "journey", { CLIENT_PAGES_ENABLED: "on", SUPABASE_ANON_KEY: "test" },
    async () => Response.json({ name: "Mehta Traders", policy: { text: saved.policy.text, version: 1, savedOn: saved.policy.savedOn }, officer: saved.officer }))
  expect(res.status).toBe(200)
  await page.setContent(await res.text())
  await expect(page.getByRole("heading", { level: 1, name: "Mehta Traders" })).toBeVisible()
  await expect(page.getByText(policy)).toBeVisible()
  await expect(page.getByRole("link", { name: "officer@fixture.test" })).toBeVisible()
})

test("discovery answers by the e-mail link, then the firm dashboard shows them", async ({ page }) => {
  await page.goto("/app/?mock=partner")
  await page.getByRole("button", { name: "Next — my clients", exact: true }).click()
  await page.getByRole("button", { name: "Next — how it works", exact: true }).click()
  await page.getByRole("button", { name: /Got it/ }).click()
  await signedOut(page)
  await page.goto("/act/#answer=mock-answer")
  await page.getByRole("checkbox", { name: "Staff records" }).check()
  await page.getByRole("button", { name: "Submit" }).click()
  await expect(page.getByText("Your answers are saved. You can close this page.")).toBeVisible()
  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k)!)
    s.signedInAs = "partner@example.test"
    localStorage.setItem(k, JSON.stringify(s))
  }, STORE)
  await page.goto("/app/")
  await page.getByRole("button", { name: "🧾 My clients (1)", exact: true }).click()
  await expect(page.getByTestId("firm-dashboard").getByText("Clients with answers")).toBeVisible()
})

// DP-39: the test data has no contacts function (as before migration 0812), so saving the colleague fails.
test("a colleague that cannot be saved is told to the firm and what was typed is kept", async ({ page }) => {
  await page.goto("/app/?mock=partner")
  await page.getByRole("button", { name: "Next — my clients", exact: true }).click()
  await page.getByRole("button", { name: "+ Add a client", exact: true }).click()
  await page.getByLabel("Client name", { exact: true }).fill("Joshi Motors")
  await page.getByLabel("Owner’s email", { exact: true }).fill("owner@joshi.example")
  await page.getByText("Add names and a colleague from your firm (optional)").click()
  await page.getByLabel("Colleague’s email", { exact: true }).fill("owner@joshi.example")
  await page.getByRole("button", { name: "Add a client", exact: true }).click()
  await expect(page.getByText("is the same as the owner")).toBeVisible()
  await page.getByLabel("Colleague’s email", { exact: true }).fill("colleague@firm.example")
  await page.getByRole("button", { name: "Add a client", exact: true }).click()
  await expect(page.getByText("The client was added, but your colleague")).toBeVisible()
  await expect(page.getByLabel("Colleague’s email", { exact: true })).toHaveValue("colleague@firm.example")
  await expect(page.getByRole("button", { name: "Try the colleague again", exact: true })).toBeVisible()
  // after a refresh, the next client starts with an empty colleague
  await page.reload() // the open form is restored
  await page.getByText("Add names and a colleague from your firm (optional)").click()
  await expect(page.getByLabel("Colleague’s email", { exact: true })).toHaveValue("")
})
