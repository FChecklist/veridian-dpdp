import { expect, test, type Page } from "@playwright/test"

// The weekly ICP routine on the signed-in page: Identify (the register), Classify (the facts and the derived flags), Prove (the sign-off).
// Mock mode, no network (src/lib/icp-mock.ts follows the same rules as drizzle/0761). Driven by accessible names only.
// NOT run on the author's small laptop (a build and a Chromium need > 2 GB free); CI's dpdp-app-e2e job is the proof surface.

async function seed(page: Page, scenario: string) {
  await page.goto(`/app/?mock=${scenario}`)
  await expect(page.getByText("Signed in as")).toBeVisible({ timeout: 10_000 })
}

test.describe("This week: Identify, Classify, Prove", () => {
  test("the owner sees three stages, a step count and the plain 'not a legal rating' line", async ({ page }) => {
    await seed(page, "owner-live")
    await expect(page.getByRole("heading", { name: "This week: Identify, Classify, Prove" })).toBeVisible()
    for (const n of ["1. Identify", "2. Classify", "3. Prove"]) await expect(page.getByRole("heading", { name: new RegExp(`^${n}`) })).toBeVisible()
    await expect(page.getByTestId("icp-score")).toContainText("It is not a rating of your legal position")
  })

  test("start from the library, classify a children's data set, and the rules show what needs a look", async ({ page }) => {
    await seed(page, "owner-live")
    await page.getByRole("button", { name: "Start from the library" }).click()
    await expect(page.getByRole("status")).toContainText("added from the library")
    const reg = page.getByTestId("icp-register")
    await expect(reg.getByRole("list", { name: /Things to look at for/ }).first()).toContainText("Not classified yet")

    await page.getByLabel("What kind of line").selectOption("person_group")
    await page.getByLabel("Name of the line").fill("Enrolled students")
    await page.getByRole("button", { name: "Add to register" }).click()
    const line = reg.locator('[data-item="Enrolled students"]')
    await line.getByRole("button", { name: "Classify or change" }).click()
    const form = line.getByRole("group", { name: "Classify Enrolled students" })
    // DP-38: one question at a time; Back keeps the earlier answer
    await form.getByRole("button", { name: "Next", exact: true }).click()
    await form.getByRole("button", { name: "Next", exact: true }).click()
    await form.getByLabel("Whose data is it?").selectOption("student")
    await form.getByRole("button", { name: "Next", exact: true }).click()
    await form.getByRole("button", { name: "Back", exact: true }).click()
    await expect(form.getByLabel("Whose data is it?")).toHaveValue("student")
    await form.getByRole("button", { name: "Show all questions", exact: true }).click()
    await form.getByLabel(/Is it children/).selectOption("yes")
    await form.getByLabel("Why do you hold it?").fill("Admission and teaching")
    await form.getByLabel("On what basis?").selectOption("not_sure")
    await form.getByLabel("How long do you keep it?").selectOption("3650")
    await form.getByRole("button", { name: "Save" }).click()
    await expect(line.getByRole("list", { name: /Things to look at for/ })).toContainText("Children's data with no basis recorded")
  })

  test("the register refuses a person's e-mail or phone number as a name", async ({ page }) => {
    await seed(page, "owner-live")
    await page.getByLabel("Name of the line").fill("asha@example.com")
    await expect(page.getByRole("alert").filter({ hasText: "looks like a person" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Add to register" })).toBeDisabled()
  })

  test("'Nothing new this week' ticks its step, a plain Identify sign-off does not; 'Sign off Prove' ticks the last step", async ({ page }) => {
    await seed(page, "owner-live")
    await expect(page.locator('[data-step="anything_new"]')).toHaveAttribute("data-done", "false")
    await page.getByRole("button", { name: "Nothing new this week" }).click()
    await expect(page.locator('[data-step="anything_new"]')).toHaveAttribute("data-done", "true")
    await page.getByRole("button", { name: "Sign off Prove" }).click()
    await expect(page.locator('[data-step="week_signed_off"]')).toHaveAttribute("data-done", "true")
  })

  test("Prove: record a document, log a breach with its 72-hour clock, and the checklist follows", async ({ page }) => {
    await seed(page, "owner-live")
    await expect(page.getByRole("heading", { name: "Prove: your records" })).toBeVisible()
    const form = page.getByRole("form", { name: "Record a document" })
    await form.getByLabel("Title").fill("Privacy notice, version 3")
    // OD-10: the place is now picked from the usual answer (the old example words), and the same words are stored.
    await form.getByLabel("Where the original is kept").selectOption("Admin office, cabinet 3")
    await form.getByRole("button", { name: "Record it" }).click()
    await expect(page.getByRole("status")).toContainText("Recorded.")
    await expect(page.getByRole("list", { name: "Records you hold" })).toContainText("Privacy notice, version 3")
    await expect(page.getByRole("list", { name: "Records you hold" })).toContainText("kept at Admin office, cabinet 3")
    await expect(page.locator('[data-step="evidence_this_week"]')).toHaveAttribute("data-done", "true")

    await page.getByLabel("What happened").fill("A staff laptop with exam marks was lost")
    await page.getByRole("button", { name: "Record the breach" }).click()
    await expect(page.getByRole("status")).toContainText("72-hour clock")
    await expect(page.getByRole("list", { name: "Breaches" })).toContainText("A staff laptop")
  })

  test("Prove: a person's e-mail in a record is refused before it is sent", async ({ page }) => {
    await seed(page, "owner-live")
    const form = page.getByRole("form", { name: "Record a document" })
    await form.getByLabel("Title").fill("Notice for asha@example.com")
    await form.getByLabel("Where the original is kept").selectOption("Admin office, cabinet 3")
    await expect(form.getByRole("alert")).toContainText("looks like a person")
    await expect(form.getByRole("button", { name: "Record it" })).toBeDisabled()
  })

  // OD-10 (owner option A, 23 Dec 2026): "where kept" and "who looks after it" are a dropdown of the usual answer plus "Other (write it)";
  // the words chosen or written are stored as one line, as before, and a line with other words opens again with those words.
  test("OD-10: the register's 'where kept' and 'who looks after it' are a choice, with 'Other (write it)' for the firm's own words", async ({ page }) => {
    await seed(page, "owner-live")
    const add = page.getByRole("form", { name: "Add a line to your register" })
    await add.getByLabel("What kind of line").selectOption("data_set")
    await add.getByLabel("Name of the line").fill("Fee receipts")
    await add.getByLabel("Where it is kept").selectOption("School ERP")
    await add.getByRole("button", { name: "Add to register" }).click()
    const reg = page.getByTestId("icp-register")
    const line = reg.locator('[data-item="Fee receipts"]')
    await expect(line).toContainText("kept in School ERP")
    // After adding, the dropdown starts afresh for the next line.
    await expect(add.getByLabel("Where it is kept")).toHaveValue("")

    await line.getByRole("button", { name: "Classify or change" }).click()
    const form = line.getByRole("group", { name: "Classify Fee receipts" })
    await form.getByRole("button", { name: "Show all questions", exact: true }).click()
    await expect(form.getByLabel("Where it is kept")).toHaveValue("School ERP")
    await form.getByLabel("Who looks after it?").selectOption("Admissions office")
    await form.getByLabel("Where it is kept").selectOption("Other (write it)")
    await form.getByLabel("Your own words for the place it is kept").fill("Accounts laptop")
    await form.getByRole("button", { name: "Save" }).click()
    await expect(line).toContainText("kept in Accounts laptop")

    // The line with the firm's own words opens on "Other (write it)" with the words in the box; the usual answer opens as chosen.
    await line.getByRole("button", { name: "Classify or change" }).click()
    const again = line.getByRole("group", { name: "Classify Fee receipts" })
    await again.getByRole("button", { name: "Show all questions", exact: true }).click()
    await expect(again.getByLabel("Where it is kept")).toHaveValue("__other__")
    await expect(again.getByLabel("Your own words for the place it is kept")).toHaveValue("Accounts laptop")
    await expect(again.getByLabel("Who looks after it?")).toHaveValue("Admissions office")
  })

  test("OD-10: 'Where the original is kept' takes the firm's own words through 'Other (write it)'", async ({ page }) => {
    await seed(page, "owner-live")
    const form = page.getByRole("form", { name: "Record a document" })
    await form.getByLabel("Title").fill("Staff training record")
    await expect(form.getByLabel("Your own words for the place of the original")).toHaveCount(0)
    await form.getByLabel("Where the original is kept").selectOption("Other (write it)")
    await form.getByLabel("Your own words for the place of the original").fill("Head office safe")
    await form.getByRole("button", { name: "Record it" }).click()
    await expect(page.getByRole("list", { name: "Records you hold" })).toContainText("kept at Head office safe")
    await expect(form.getByLabel("Where the original is kept")).toHaveValue("")
  })

  test("a staff member does not get the routine at all", async ({ page }) => {
    await seed(page, "staff")
    await expect(page.getByRole("heading", { name: "This week: Identify, Classify, Prove" })).toHaveCount(0)
  })
})
