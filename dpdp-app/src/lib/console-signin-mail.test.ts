// Sign-in link mail sender (P07 live wiring). Tests first. The network is a fake fetch.
import { describe, expect, test } from "bun:test"
import { makeSigninSender } from "./console-signin-mail"

const good = { DPDP_SIGNIN_MAIL_KEY: "k-test", DPDP_SIGNIN_MAIL_FROM: "sender@example.com", DPDP_SIGNIN_LINK_BASE: "https://dpdp.example.com", DPDP_SIGNIN_WORDING_APPROVED: "1" }

function fakeFetch(status = 200) {
  const calls: { url: string; init: RequestInit }[] = []
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response("", { status })
  }) as unknown as typeof fetch
  return { f, calls }
}

describe("refusals before any send", () => {
  test("no wording approval: the sender is not built", () => {
    expect(() => makeSigninSender(fakeFetch().f, { ...good, DPDP_SIGNIN_WORDING_APPROVED: undefined }, "s", "b")).toThrow("wording not approved")
  })
  test("the approval must be exactly \"1\"", () => {
    expect(() => makeSigninSender(fakeFetch().f, { ...good, DPDP_SIGNIN_WORDING_APPROVED: "yes" }, "s", "b")).toThrow("wording not approved")
  })
  test("a missing key, sender or base is refused", () => {
    expect(() => makeSigninSender(fakeFetch().f, { ...good, DPDP_SIGNIN_MAIL_KEY: "" }, "s", "b")).toThrow("not configured")
    expect(() => makeSigninSender(fakeFetch().f, { ...good, DPDP_SIGNIN_MAIL_FROM: undefined }, "s", "b")).toThrow("not configured")
    expect(() => makeSigninSender(fakeFetch().f, { ...good, DPDP_SIGNIN_LINK_BASE: undefined }, "s", "b")).toThrow("not configured")
  })
  test("a link base that is not https is refused", () => {
    expect(() => makeSigninSender(fakeFetch().f, { ...good, DPDP_SIGNIN_LINK_BASE: "http://x" }, "s", "b")).toThrow("https")
  })
})

describe("sending", () => {
  test("one POST to the mail API with the bearer key, the exact address, and the token only in the link", async () => {
    const { f, calls } = fakeFetch(200)
    const send = makeSigninSender(f, good, "Subject", "Body")
    await send("owner@example.com", "TOK-123")
    expect(calls.length).toBe(1)
    expect(calls[0]!.url).toBe("https://api.resend.com/emails")
    const payload = JSON.parse(String(calls[0]!.init.body))
    expect(payload.to).toEqual(["owner@example.com"])
    expect(payload.text).toContain("https://dpdp.example.com/console/signin?token=TOK-123")
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer k-test")
  })
  test("a refused send throws a constant message with no address and no token", async () => {
    const { f } = fakeFetch(500)
    const send = makeSigninSender(f, good, "Subject", "Body")
    let msg = ""
    try { await send("owner@example.com", "TOK-123") } catch (e) { msg = String(e) }
    expect(msg).toContain("status 500")
    expect(msg).not.toContain("owner@example.com")
    expect(msg).not.toContain("TOK-123")
  })
})
