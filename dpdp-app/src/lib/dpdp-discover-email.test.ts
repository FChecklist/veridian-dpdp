// DPDP-055, 056, 057: the Discover link in the Monday e-mail. The Edge Function itself runs here with a stand-in database
// and a stand-in sender: every outbound request is caught, so nothing is ever sent. The paths are held in variables so tsc
// does not follow them (see dpdp-monday-invite-footer.test.ts).
import { afterAll, describe, expect, mock, test } from "bun:test"

const INDEX = "../../../supabase/functions/dpdp-monday-email/index.ts"
const RENDER = "../../../supabase/functions/dpdp-monday-email/render.ts"
const TOKEN = "a".repeat(64)

const digest = (n: string) => ({
  membershipId: `m-${n}`, identityId: `i-${n}`, orgId: "org-1", orgName: "Acme", orgProduct: "firm", email: `${n}@acme-fixture.co.in`,
  level: "staff", roleKind: "staff", weekKey: "2026-W52", today: "2026-12-21", unsubscribed: false, statutoryOnly: false,
  alreadySentThisWeek: false, jobs: [], escalatedToMe: [], owners: [], coordinators: [],
})

const sendRows = new Set<string>()
const tokensFor: string[] = []
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const answer = (data: unknown) => ({ data, error: null })
  switch (fn) {
    case "dpdp_timer_build_monday_digests": return answer([digest("in-group"), digest("out-group")])
    case "dpdp_timer_discover_recipients": return answer(["m-in-group"])
    case "dpdp_timer_record_email_send": {
      const key = `${args.p_membership_id}|${args.p_kind}|${args.p_period_key}`
      if (sendRows.has(key)) return answer({ id: null, duplicate: true })
      sendRows.add(key)
      return answer({ id: `send-${sendRows.size}`, unsubscribeToken: "b".repeat(64), duplicate: false })
    }
    case "dpdp_timer_issue_answer_token": tokensFor.push(String(args.p_membership_id)); return answer(TOKEN)
    default: return answer(null)
  }
}
mock.module("npm:@supabase/supabase-js@2", () => ({
  createClient: () => ({ rpc, auth: { admin: { generateLink: async () => ({ data: null, error: null }) } } }),
}))

const sent: Array<{ to: unknown; text: string }> = []
const env: Record<string, string> = {
  SUPABASE_URL: "http://stub.invalid", SUPABASE_SERVICE_ROLE_KEY: "stub-key", DPDP_TIMER_SECRET: "t".repeat(32), RESEND_API_KEY: "stub",
  APP_ORIGIN: "https://app.invalid", DPDP_DISCOVER_GROUPS: "all_employees", DPDP_EMAIL_AI_LINK_ENABLED: "0", DPDP_EMAIL_AI_CHANGES_ENABLED: "0",
}
const realFetch = globalThis.fetch
let handler: (req: Request) => Promise<Response>
const g = globalThis as unknown as { Deno?: unknown }
const realDeno = g.Deno
g.Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h } }
globalThis.fetch = (async (input: string, init?: RequestInit) => {
  if (String(input).endsWith("/rest/v1/rpc/dpdp_mail_gate")) return Response.json({ send: true, reason: "live", mode: "LIVE" })
  if (String(input) === "https://api.resend.com/emails") {
    const body = JSON.parse(String(init?.body)) as { to: unknown; text: string }
    sent.push(body)
    return Response.json({ id: `stub-${sent.length}` })
  }
  throw new Error("no other request is allowed")
}) as typeof fetch
afterAll(() => { globalThis.fetch = realFetch; g.Deno = realDeno })

const run = async () => (await handler(new Request("http://stub.invalid/", {
  method: "POST", headers: { authorization: `Bearer ${env.DPDP_TIMER_SECRET}` }, body: JSON.stringify({ job: "monday", orgId: "org-1" }),
}))).json() as Promise<{ sent: number; failed: number }>

describe("Discover link in the Monday e-mail", () => {
  test("only the chosen group gets it, one link, only the token in it, and a second run sends nothing", async () => {
    await import(INDEX)
    const first = await run()
    expect([first.sent, first.failed]).toEqual([1, 0])
    expect(sent.length).toBe(1)
    expect(JSON.stringify(sent[0].to)).toContain("in-group@acme-fixture.co.in")
    const links = sent[0].text.match(/https:\/\/app\.invalid\/act\/\S*/g) ?? []
    expect(links).toEqual([`https://app.invalid/act/#answer=${TOKEN}`])
    expect(tokensFor).toEqual(["m-in-group"])
    const second = await run()
    expect(second.sent).toBe(0)
    expect(sent.length).toBe(1)
    expect(sendRows.size).toBe(1)
  })

  test("a digest carries the block only when asked, and a dry run keeps the placeholder", async () => {
    const render = (await import(RENDER)) as { renderDigest: (d: unknown, l: unknown) => { text: string; html: string } }
    const links = { signIn: null, actions: null, unsubscribeUrl: null, appHome: "https://app.invalid/app/" }
    expect(render.renderDigest(digest("x"), links).text).not.toContain("Answer now")
    const dry = render.renderDigest(digest("x"), { ...links, answerPage: null })
    expect(dry.text.match(/\{\{ANSWER_LINK\}\}/g)?.length).toBe(1)
    expect(dry.html).not.toContain("<input")
  })
})
