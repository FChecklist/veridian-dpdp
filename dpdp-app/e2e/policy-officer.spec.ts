import { test, expect } from "@playwright/test"

// DPDP-033 and DPDP-037 (mock mode): the owner saves a policy and sees it again; the saved officer name comes back from the officer record.
test("owner saves a policy and the officer, and both come back after a reload", async ({ page }) => {
  await page.goto("/app/?mock=owner-live")
  await expect(page.getByText("Signed in as")).toBeVisible({ timeout: 10_000 })
  const welcome = page.getByRole("button", { name: "Got it — show me my controls", exact: true })
  if (await welcome.isVisible().catch(() => false)) await welcome.click()

  const policy = "This is the fixture organisation's own policy text."
  await page.getByLabel("Policy text", { exact: true }).fill(policy)
  await page.getByRole("button", { name: "Save policy", exact: true }).click()
  await expect(page.getByText("Saved as version 1.")).toBeVisible()

  await page.getByLabel("Officer name", { exact: true }).fill("Fixture Officer")
  await page.getByLabel("Officer e-mail", { exact: true }).fill("officer@fixture.test")
  await expect(page.getByLabel("How was the officer appointed?")).toHaveValue("") // nothing is pre-set
  await page.getByLabel("How was the officer appointed?").selectOption("board_resolution")
  await page.getByRole("button", { name: "Save officer", exact: true }).click()
  await expect(page.getByText("Officer saved.")).toBeVisible()

  await page.goto("/app/")
  await expect(page.getByLabel("Policy text", { exact: true })).toHaveValue(policy)
  await expect(page.getByLabel("Officer name", { exact: true })).toHaveValue("Fixture Officer")
})
