// Sign-in link mail sender tests (P07 live wiring). The network is a fake fetch; the wording is passed in for tests only.
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { buildSigninSender } from "./console-signin-mail-core"
import { makeSigninSender } from "./console-signin-mail"
import { SIGNIN_MAIL_WORDING } from "./console-signin-wording"

const good = {
  DPDP_SIGNIN_MAIL_KEY: "k-test",
  DPDP_SIGNIN_MAIL_FROM: "sender@example.com",
  DPDP_SIGNIN_LINK_BASE: "https://dpdp.example.com",
  DPDP_SIGNIN_WORDING_APPROVED: "1",
}
const approvedTestWording = { approved: true, subject: "test subject", body: "test body" }

function fakeFetch(status = 200) {
  const calls: { url: string; init: RequestInit }[] = []
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response("", { status })
  }) as unknown as typeof fetch
  return { f, calls }
}

describe("refusals before any send", () => {
  test("the real wording is not approved in code today: the public sender is not built, whatever the env says", () => {
    expect(SIGNIN_MAIL_WORDING.approved).toBe(false)
    expect(() => makeSigninSender(fakeFetch().f, good)).toThrow("wording not approved in code")
  })
  test("the env switch alone is not enough (the approval is a code change)", () => {
    expect(() => buildSigninSender({ ...approvedTestWording, approved: false }, fakeFetch().f, good)).toThrow("wording not approved in code")
    expect(() => buildSigninSender(approvedTestWording, fakeFetch().f, { ...good, DPDP_SIGNIN_WORDING_APPROVED: undefined })).toThrow("not enabled")
  })
  test("a missing key, sender or base is refused", () => {
    expect(() => buildSigninSender(approvedTestWording, fakeFetch().f, { ...good, DPDP_SIGNIN_MAIL_KEY: "" })).toThrow("not configured")
    expect(() => buildSigninSender(approvedTestWording, fakeFetch().f, { ...good, DPDP_SIGNIN_MAIL_FROM: undefined })).toThrow("not configured")
  })
  test("a link base that is not https is refused", () => {
    expect(() => buildSigninSender(approvedTestWording, fakeFetch().f, { ...good, DPDP_SIGNIN_LINK_BASE: "http://x" })).toThrow("https")
  })
})

describe("sending (approved test wording, fake network)", () => {
  test("the link carries the token in the FRAGMENT, never in the query string", async () => {
    const { f, calls } = fakeFetch()
    const send = buildSigninSender(approvedTestWording, f, good)
    await send("reader@example.com", "tok+/=abc")
    const payload = JSON.parse(String(calls[0].init.body)) as { text: string }
    expect(payload.text).toContain("https://dpdp.example.com/console/signin#token=tok%2B%2F%3Dabc")
    expect(payload.text).not.toContain("?token=")
    expect(calls[0].url).toBe("https://api.resend.com/emails")
  })

  test("the request uses the bearer key, the configured sender and the given subject and body", async () => {
    const { f, calls } = fakeFetch()
    const send = buildSigninSender(approvedTestWording, f, good)
    await send("reader@example.com", "t")
    const init = calls[0].init
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer k-test")
    const payload = JSON.parse(String(init.body)) as { from: string; to: string[]; subject: string; text: string }
    expect(payload.from).toBe("sender@example.com")
    expect(payload.to).toEqual(["reader@example.com"])
    expect(payload.subject).toBe("test subject")
    expect(payload.text.startsWith("test body")).toBe(true)
    expect(init.signal).toBeDefined()
  })

  test("a refused send throws a message with no address and no token", async () => {
    const { f } = fakeFetch(500)
    const send = buildSigninSender(approvedTestWording, f, good)
    let message = ""
    try {
      await send("reader@example.com", "secret-token-value")
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe("sign-in mail refused (status 500)")
    expect(message).not.toContain("reader@example.com")
    expect(message).not.toContain("secret-token-value")
  })
})

// The test-only builder (buildSigninSender) is reached in production only through the production entry (audit V6 N8). The
// live module uses makeSigninSender from console-signin-mail.ts, which always passes the code wording.
describe("buildSigninSender has one production importer (audit V6 N8, W10)", () => {
  test("in non-test code under all of src, only console-signin-mail.ts imports console-signin-mail-core", () => {
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.(ts|mts|tsx|mjs)$/.test(name) && !/\.test\.(ts|mts|tsx)$/.test(name) && name !== "console-signin-mail-core.ts" && name !== "console-signin-mail.ts") {
          if (readFileSync(path, "utf8").includes("console-signin-mail-core")) offenders.push(path)
        }
      }
    }
    walk(join(import.meta.dir, ".."))
    expect(offenders).toEqual([])
  })
})
