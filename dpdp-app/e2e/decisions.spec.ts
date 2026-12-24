import { expect, test } from "@playwright/test"

// DPDP-062, 065, 070: Decide, Data map and Your history. Mock mode, no network.
test("the owner records one delete and one move-to-link, and the data map and own history show them", async ({ page }) => {
  await page.goto("/app/?mock=owner-live")
  await page.getByRole("button", { name: "Start from the library" }).click()
  await expect(page.getByRole("status")).toContainText("added from the library")
  await page.goto("/app/")
  await page.getByRole("button", { name: "Decide: keep a note of what to delete or move" }).click()
  const decide = page.getByRole("region", { name: "Decide" })
  const first = decide.getByRole("listitem").nth(0)
  const second = decide.getByRole("listitem").nth(1)
  await first.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(first).toContainText("· Delete")
  await second.getByRole("textbox").fill("https://files.example.test/folder")
  await second.getByRole("button", { name: "Move to link" }).click()
  await expect(second).toContainText("Move to https://files.example.test/folder")

  const name = (await first.getAttribute("data-decide"))!
  await page.getByRole("button", { name: "Data map", exact: true }).click()
  const row = page.locator(`tr[data-map="${name}"]`)
  await expect(row.getByRole("cell")).toHaveCount(5)
  await expect(row.getByRole("cell").nth(0)).toHaveText(name)
  await expect(row.getByRole("cell").nth(4)).toHaveText("Delete")

  await page.getByRole("button", { name: "Your history", exact: true }).click()
  await expect(page.getByRole("region", { name: "Your history" })).toContainText("Recorded a decision: move to a link")
})
