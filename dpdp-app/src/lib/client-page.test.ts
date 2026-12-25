/// <reference types="bun-types" />
// Plan steps DPDP-042 and DPDP-043: the public client page is off by default, shows only published clients, and leaks nothing extra.
import { describe, expect, test } from "bun:test"
import { DRAFT_BANNER, GRIEVANCE_TIMES, renderClientPage, serveClientPage, type PublicClient } from "./client-page"

const ORG: PublicClient = {
  name: "Fixture <Traders>",
  policy: { text: "We keep what you give us.\n<script>x</script>", version: 2, savedOn: "2026-12-24" },
  officer: { name: "Fixture Officer", email: "officer@fixture.test", designation: "Director" },
}
const ON = { CLIENT_PAGES_ENABLED: "on", SUPABASE_ANON_KEY: "publishable-test-key" }
const req = (method = "GET") => new Request("https://example.test/o/fixture-traders", { method })
const answer = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 })

describe("/o/<slug>", () => {
  test("a published fixture organisation renders with its policy, officer, both times, copy link and print rules", async () => {
    const res = await serveClientPage(req(), "fixture-traders", ON, answer(ORG))
    expect(res.status).toBe(200)
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("cache-control")).toBe("no-store")
    const html = await res.text()
    for (const s of ["Fixture &lt;Traders&gt;", "We keep what you give us.", "Fixture Officer, Director", "officer@fixture.test", GRIEVANCE_TIMES, DRAFT_BANNER, "Copy link", "@media print"]) expect(html).toContain(s)
    expect(html).not.toContain("<script>x</script>")
  })
  test("an unpublished or unknown slug is a 404", async () => {
    expect((await serveClientPage(req(), "nobody", ON, answer(null))).status).toBe(404)
  })
  test("off by default: without the switch nothing is looked up", async () => {
    let calls = 0
    const spy = async () => { calls++; return new Response("null") }
    for (const env of [{ SUPABASE_ANON_KEY: "k" }, { ...ON, CLIENT_PAGES_ENABLED: "true" }, { CLIENT_PAGES_ENABLED: "on" }]) {
      expect((await serveClientPage(req(), "fixture-traders", env, spy)).status).toBe(404)
    }
    expect(calls).toBe(0)
  })
  test("only the publishable key and the slug are sent, to the one public function", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    await serveClientPage(req(), "fixture-traders", ON, async (url, init) => { seen.push({ url, init }); return new Response("null") })
    expect(seen[0].url).toEndWith("/rest/v1/rpc/dpdp_public_page")
    expect(seen[0].init?.body).toBe('{"p_slug":"fixture-traders"}')
    expect((seen[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer publishable-test-key")
  })
  test("extra fields in the answer are never printed", () => {
    const html = renderClientPage({ ...ORG, ...({ orgId: "org_secret", phone: "99999" } as object) })
    expect(html).not.toContain("org_secret")
    expect(html).not.toContain("99999")
  })
  test("an address cannot add parameters to the mail link", () => {
    const html = renderClientPage({ ...ORG, officer: { name: "F", email: "a@fixture.test?bcc=x%40y.test&body=hi", designation: null } })
    const href = /href="(mailto:[^"]*)"/.exec(html)?.[1] ?? ""
    expect(href).toStartWith("mailto:a@fixture.test%3Fbcc")
    expect(href).not.toMatch(/[?&]/)
  })
  test("other methods are refused and a server error is not a page", async () => {
    expect((await serveClientPage(req("PUT"), "fixture-traders", ON, answer(ORG))).status).toBe(405)
    expect((await serveClientPage(req(), "fixture-traders", ON, async () => new Response("x", { status: 500 }))).status).toBe(503)
  })
})

describe("the request form on the public page (point 19)", () => {
  const FORM = { ...ON, PUBLIC_REQUEST_KEY: "k".repeat(32), TURNSTILE_SITE_KEY: "site-key", TURNSTILE_SECRET_KEY: "secret-key" }
  const post = (body: string) => new Request("https://fixture.test/o/fixture-traders", { method: "POST", body })
  const stub = (person: boolean, answer: string, seen: Array<{ url: string; body: string }> = []) => async (url: string, init?: RequestInit) => {
    seen.push({ url, body: String(init?.body) })
    return new Response(url.includes("siteverify") ? `{"success":${person}}` : answer)
  }
  const page = async (env: typeof ON, ready: string) => (await serveClientPage(req(), "fixture-traders", env, async (url) => new Response(url.endsWith("_ready") ? ready : JSON.stringify(ORG)))).text()

  test("shown only with a bot check configured and a database that is ready", async () => {
    expect(await page(FORM, "true")).toContain("Send the request")
    expect(await page(FORM, "false")).not.toContain("Send the request")
    expect(await page(FORM, '{"code":"PGRST202"}')).not.toContain("Send the request")
    expect(await page(ON, "true")).not.toContain("Send the request")
  })
  test("a passed check sends the fields with the key and shows the reference", async () => {
    const seen: Array<{ url: string; body: string }> = []
    const res = await serveClientPage(post("type=access&contact=a%40fixture.test&cf-turnstile-response=x"), "fixture-traders", FORM, stub(true, '{"ok":true,"ref":"RR-1"}', seen))
    expect(seen[1].url).toEndWith("/rest/v1/rpc/dpdp_public_request")
    expect(seen[1].body).toContain('"p_contact":"a@fixture.test"')
    expect(seen[1].body).toContain('"p_source":"')
    expect(await res.text()).toContain("RR-1")
  })
  test("a failed check sends nothing to the database; refusals are said plainly; without setup there is no form to post to", async () => {
    const seen: Array<{ url: string; body: string }> = []
    expect((await serveClientPage(post("type=access&cf-turnstile-response=x"), "fixture-traders", FORM, stub(false, "null", seen))).status).toBe(400)
    expect(seen.length).toBe(1)
    expect((await serveClientPage(post("type=access&cf-turnstile-response=x"), "fixture-traders", FORM, stub(true, '{"ok":false,"reason":"limit"}'))).status).toBe(429)
    expect((await serveClientPage(post("type=access"), "fixture-traders", ON, stub(true, "null"))).status).toBe(404)
  })
})
