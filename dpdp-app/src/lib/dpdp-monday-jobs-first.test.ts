// DP-22: with the switch on, a person's own jobs come before the longer notes. Off (the default) keeps today's order.
// The renderer is loaded by a path held in a variable, as in dpdp-monday-invite-footer.test.ts.
import { expect, test } from "bun:test"

const RENDER_PATH = "../../../supabase/functions/dpdp-monday-email/render.ts"
type Render = { renderDigest: (digest: unknown, links: unknown, kind: "monday_digest") => { html: string; text: string } }
const render = (await import(RENDER_PATH)) as Render

const digest = {
  membershipId: "m-test", identityId: "i-test", orgId: "org-test", orgName: "Test Org", orgProduct: "firm",
  email: "person@example.test", level: "staff", roleKind: "staff", weekKey: "2026-W52", today: "2026-12-21",
  unsubscribed: false, statutoryOnly: false, alreadySentThisWeek: false, owners: [], coordinators: [], escalatedToMe: [],
  jobs: [{ obligationId: "o1", what: "Put up the privacy notice", area: "Notices", isMine: true, state: "open", dueOn: "2026-12-28", assigneeEmail: "person@example.test" }],
}
const links = { signIn: null, actions: null, unsubscribeUrl: null, appHome: "https://veridian-aios.com/app" }

test("jobs come first only when the switch is on", () => {
  const before = render.renderDigest(digest, links, "monday_digest").text
  const after = render.renderDigest({ ...digest, jobsFirst: true }, links, "monday_digest").text
  expect(before.indexOf("YOUR CONTROLS (1)")).toBeGreaterThan(before.indexOf("WAYS TO DO THIS"))
  expect(after.indexOf("YOUR CONTROLS (1)")).toBeLessThan(after.indexOf("WAYS TO DO THIS"))
  expect(after.split("YOUR CONTROLS (1)").length).toBe(2)
  expect(after).toContain("controls above")
})
