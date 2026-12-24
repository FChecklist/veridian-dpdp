// Audit M1 (0.3.0): the invite code is e-mailed only in the Monday digest of an
// ACTIVE OWNER. This test loads the Edge Function's own renderer (the same file
// that index.ts runs) and checks the HTML and text it produces for an owner and
// for a staff member.
//
// The renderer is loaded with a runtime import of a path held in a variable.
// Why: tsc (this app's typecheck) rejects '.ts' import paths outside src/, and
// the renderer's own imports are outside src/. A runtime import is resolved by
// bun, and tsc does not follow it.
import { describe, expect, test } from "bun:test"

const RENDER_PATH = "../../../supabase/functions/dpdp-monday-email/render.ts"

type RenderedEmail = { subject: string; html: string; text: string }
type RenderModule = {
  INVITE_ASK: string
  SHARE_ASK: string
  renderDigest: (digest: unknown, links: unknown, kind: "monday_digest" | "statutory") => RenderedEmail
}
const render = (await import(RENDER_PATH)) as RenderModule

const JOIN_CODE = "ABCD2345"
const REFER_CODE = "REFER234"
const JOIN_URL = `https://veridian-aios.com/?join=${JOIN_CODE}`

// Only the fields the renderer reads for a plain Monday digest. Everything else
// is left out on purpose: the test is about the invite line, not the job list.
function digestFor(level: "owner" | "staff"): unknown {
  return {
    membershipId: "m-test",
    identityId: "i-test",
    orgId: "org-test",
    orgName: "Test Org",
    orgProduct: "firm",
    email: "person@example.test",
    level,
    roleKind: level === "owner" ? "owner" : "staff",
    referralCode: REFER_CODE,
    inviteCode: JOIN_CODE,
    weekKey: "2026-W52",
    today: "2026-12-21",
    unsubscribed: false,
    statutoryOnly: false,
    alreadySentThisWeek: false,
    owners: [],
    coordinators: [],
    jobs: [],
    escalatedToMe: [],
  }
}

const LINKS = {
  signIn: null,
  actions: null,
  unsubscribeUrl: null,
  appHome: "https://veridian-aios.com/app",
}

describe("Monday digest: invite line only for owners (audit M1)", () => {
  test("an active owner's digest carries the join link in text and HTML", () => {
    const out = render.renderDigest(digestFor("owner"), LINKS, "monday_digest")
    expect(out.text).toContain(`${render.INVITE_ASK}: ${JOIN_URL}`)
    expect(out.html).toContain(JOIN_URL)
  })

  test("a staff digest has no join code, no join link and no invite ask", () => {
    const out = render.renderDigest(digestFor("staff"), LINKS, "monday_digest")
    expect(out.text).not.toContain(JOIN_CODE)
    expect(out.html).not.toContain(JOIN_CODE)
    expect(out.text).not.toContain(render.INVITE_ASK)
    expect(out.html).not.toContain(render.INVITE_ASK)
  })

  test("a staff digest still carries the refer ask (only the join code is owner-only)", () => {
    const out = render.renderDigest(digestFor("staff"), LINKS, "monday_digest")
    expect(out.text).toContain(`${render.SHARE_ASK}: https://veridian-aios.com/?ref=${REFER_CODE}`)
  })

  test("a statutory-only e-mail never carries the join code, even for an owner", () => {
    const out = render.renderDigest(digestFor("owner"), LINKS, "statutory")
    expect(out.text).not.toContain(JOIN_CODE)
    expect(out.html).not.toContain(JOIN_CODE)
  })
})
