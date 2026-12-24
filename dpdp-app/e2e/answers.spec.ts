import { expect, test, type Page } from "@playwright/test"

// DPDP-052, 054, 059: per-person answers, on the signed-in page and from the e-mail link. Mock mode, no network.

const STORE = "dpdp-mock-state-v4"
async function signedInAs(page: Page, email: string | null) {
  await page.evaluate(([k, e]) => {
    const s = JSON.parse(localStorage.getItem(k!)!)
    s.signedInAs = e
    localStorage.setItem(k!, JSON.stringify(s))
  }, [STORE, email] as const)
}

test.describe("Answers", () => {
  test("the signed-in page: tick two lines, submit, and the client dashboard shows them", async ({ page }) => {
    await page.goto("/app/?mock=owner-live")
    await page.getByRole("button", { name: "Start from the library" }).click()
    await expect(page.getByRole("status")).toContainText("added from the library")
    await page.goto("/app/")
    const mine = page.getByRole("region", { name: "What do you hold?" })
    await mine.getByRole("radio", { name: "I hold some of these" }).check()
    await mine.getByRole("checkbox").nth(0).check()
    await mine.getByRole("checkbox").nth(1).check()
    await mine.getByRole("button", { name: "Submit" }).click()
    await expect(mine.getByRole("status")).toHaveText("Your answers are saved.")
    await expect(page.getByTestId("client-dashboard").getByText("Data items held")).toBeVisible()
  })

  test("the e-mail link: refused for someone else, works once, and the firm dashboard shows it", async ({ page }) => {
    await page.goto("/app/?mock=partner")
    await page.getByRole("button", { name: "Next — my clients", exact: true }).click()
    await page.getByRole("button", { name: "Next — how it works", exact: true }).click()
    await page.getByRole("button", { name: /Got it/ }).click()
    await page.goto("/act/#answer=mock-answer")
    await expect(page.getByText("This link is not valid or has expired")).toBeVisible()
    await signedInAs(page, null)
    await page.goto("/act/#answer=mock-answer-expired")
    await page.reload()
    await expect(page.getByText("This link is not valid or has expired")).toBeVisible()
    await page.goto("/act/#answer=mock-answer")
    await page.reload()
    await page.getByRole("checkbox", { name: "Staff records" }).check()
    await page.getByRole("button", { name: "Submit" }).click()
    await expect(page.getByText("Your answers are saved. You can close this page.")).toBeVisible()
    await page.reload()
    await expect(page.getByText("This link has already been used. Nothing has changed.")).toBeVisible()
    await signedInAs(page, "partner@example.test")
    await page.goto("/app/")
    await page.getByRole("button", { name: "🧾 My clients (1)", exact: true }).click()
    await expect(page.getByTestId("firm-dashboard").getByText("Clients with answers")).toBeVisible()
  })
})
