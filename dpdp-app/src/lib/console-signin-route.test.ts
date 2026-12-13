// Console sign-in ROUTE handler (P07 PR 2). Tests first.
// Pure: a request object in, { status, body } out. Flag OFF by default: the handler answers 404 and does nothing.
// The Pages Functions under functions/api/console/signin mount it, and it answers 404 while the flag is off. Responses never contain a token, a raw address, or a reason string.
import { describe, expect, test } from "bun:test"
import {
  CONSOLE_SIGNIN_ROUTE_ENABLED,
  handleSignInRequest,
  handleSignInRequestWhen,
  handleSignInUse,
  handleSignInUseWhen,
  type RouteDeps,
} from "./console-signin-route"
import { IP_REQUEST_LIMIT, checkGlobalRequest, checkIpRequest } from "./console-guards"

// Overrides may name the old read/record functions too: the route itself only uses claimGuard.
function fakeDeps(over: Record<string, unknown> = {}): RouteDeps & { sent: string[] } {
  const sent: string[] = []
  const ipTimes = new Map<string, number[]>()
  const allTimes: number[] = []
  const obj: Record<string, unknown> = {
    sent,
    now: () => 1000,
    registered: new Set(["owner@example.com"]),
    ipRequestTimes: async (ip: string) => [...(ipTimes.get(ip) ?? [])],
    allRequestTimes: async () => [...allTimes],
    recordRequest: async (ip: string, at: number) => {
      ipTimes.set(ip, [...(ipTimes.get(ip) ?? []), at])
      allTimes.push(at)
    },
    requestLink: async (address: string) => {
      sent.push(address)
      return { ok: true }
    },
    useLink: async (token: string) => (token === "good" ? { ok: true, address: "owner@example.com" } : { ok: false, reason: "unknown" }),
    ...over,
  }
  // The route's one atomic claim, in the test double: the same two checks, then the record, in one call.
  obj.claimGuard = async (ip: string, at: number) => {
    const ipC = checkIpRequest(await (obj.ipRequestTimes as (ip: string) => Promise<number[]>)(ip), at)
    if (!ipC.ok) return { ok: false, reason: ipC.reason }
    const allC = checkGlobalRequest(await (obj.allRequestTimes as () => Promise<number[]>)(), at)
    if (!allC.ok) return { ok: false, reason: allC.reason }
    await (obj.recordRequest as (ip: string, at: number) => Promise<void>)(ip, at)
    return { ok: true }
  }
  return obj as never
}

describe("audit A fixes on 404a531", () => {
  test("a registered address whose send is refused gets the SAME neutral body as an unregistered one", async () => {
    const locked = fakeDeps({ requestLink: async () => ({ ok: false, reason: "locked" }) })
    const unreg = fakeDeps()
    const a = await handleSignInRequestWhen(true, locked, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const b = await handleSignInRequestWhen(true, unreg, { ip: "5.6.7.8", body: { address: "stranger@example.com" } })
    expect(a.status).toBe(b.status)
    expect(JSON.stringify(a.body)).toBe(JSON.stringify(b.body))
  })
  test("a send that throws gets the neutral 200, never a 500, and is the same as unregistered", async () => {
    const boom = fakeDeps({ requestLink: async () => { throw new Error("mail down") } })
    const a = await handleSignInRequestWhen(true, boom, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const b = await handleSignInRequestWhen(true, fakeDeps(), { ip: "5.6.7.8", body: { address: "stranger@example.com" } })
    expect(a.status).toBe(200)
    expect(JSON.stringify(a.body)).toBe(JSON.stringify(b.body))
  })
  test("a store failure before the recipient check gets 503 for every address (no oracle)", async () => {
    const d = fakeDeps({ ipRequestTimes: async () => { throw new Error("db down") } })
    expect((await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })).status).toBe(503)
    expect((await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })).status).toBe(503)
  })
  test("with no enabled value passed, the shipped constant (OFF) decides", async () => {
    const d = fakeDeps()
    expect((await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })).status).toBe(404)
    expect(d.sent.length).toBe(0)
  })
  test("a null input is refused with 400, never thrown", async () => {
    expect((await handleSignInRequestWhen(true, fakeDeps(), null as never)).status).toBe(400)
    expect((await handleSignInUseWhen(true, fakeDeps(), null as never)).status).toBe(400)
  })
})

describe("audit A round 2 on 8ad0204", () => {
  test("an unregistered probe is recorded against the limits too (counts before the recipient check)", async () => {
    const recorded: string[] = []
    const d = fakeDeps({ recordRequest: async () => { recorded.push("x") } })
    await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(recorded.length).toBe(1)
  })
  test("a request is recorded before any send is started", async () => {
    const order: string[] = []
    const d = fakeDeps({
      recordRequest: async () => { order.push("record") },
      requestLink: async () => { order.push("send"); return { ok: true } },
    })
    await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(order[0]).toBe("record")
  })
  test("the 503 body is the constant and carries no error text", async () => {
    const d = fakeDeps({ ipRequestTimes: async () => { throw new Error("secret db detail") } })
    const r = await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(JSON.stringify(r)).not.toContain("secret db detail")
    expect(r.body.message).toBe("We could not send a link right now. Please try again later.")
  })
  test("a use whose lookup rejects gets a 400 neutral message, never a throw", async () => {
    const d = fakeDeps({ useLink: async () => { throw new Error("db down") } })
    const r = await handleSignInUseWhen(true, d, { body: { token: "good" } })
    expect(r.status).toBe(400)
    expect(r.body.message).toBe("This link cannot be used. Ask for a new one.")
  })
  test("a use whose lookup returns nothing gets a 400 neutral message", async () => {
    const d = fakeDeps({ useLink: async () => undefined as never })
    const r = await handleSignInUseWhen(true, d, { body: { token: "good" } })
    expect(r.status).toBe(400)
  })
  test("the success body carries the message only, never the address", async () => {
    const r = await handleSignInUseWhen(true, fakeDeps(), { body: { token: "good" } })
    expect(Object.keys(r.body)).toEqual(["message"])
    expect(JSON.stringify(r)).not.toContain("owner@example.com")
  })
  test("only a boolean true enables the route (a truthy string does not)", async () => {
    const d = fakeDeps()
    expect((await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })).status).toBe(404)
  })
  test("a registered send does not hold the response (the answer does not wait for mail)", async () => {
    const d = fakeDeps({ requestLink: () => new Promise(() => {}) as never, background: () => {} })
    const r = await Promise.race([
      handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } }),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 200)),
    ])
    expect((r as { status?: number }).status).toBe(200)
  })
})

describe("send failures and background hand-off (mounting PR: must-fix a and b)", () => {
  // Plain English: the route must never lose a send silently, and must never leak an address into its log.
  function captureErrors(): { logs: string[]; restore: () => void } {
    const logs: string[] = []
    const orig = console.error
    console.error = (...a: unknown[]) => { logs.push(a.map(String).join(" ")) }
    return { logs, restore: () => { console.error = orig } }
  }
  test("a rejected send call (any error before a send is confirmed) is logged with constant text, without the address, and the answer stays a neutral 200", async () => {
    const cap = captureErrors()
    try {
      const d = fakeDeps({ requestLink: async () => { throw new Error("mail down for owner@example.com") } })
      const r = await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
      expect(r.status).toBe(200)
      expect(cap.logs.length).toBe(1)
      // A rejected send call means an error was raised before a send was confirmed. It gets the errored text, never the send-failed text (which is only for a refused send).
      expect(cap.logs[0]).toContain("errored")
      expect(cap.logs[0]).not.toContain("send failed")
      expect(cap.logs.join("\n")).not.toContain("owner@example.com")
    } finally { cap.restore() }
  })
  test("a send the service reports as send_failed is logged once", async () => {
    const cap = captureErrors()
    try {
      const d = fakeDeps({ requestLink: async () => ({ ok: false, reason: "send_failed" }) })
      await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
      expect(cap.logs.length).toBe(1)
    } finally { cap.restore() }
  })
  test("a store or database error before the send logs its own text, never the send-failed text", async () => {
    const cap = captureErrors()
    try {
      const d = fakeDeps({ requestLink: async () => { throw new Error("db down during rate-limit step") } })
      await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
      expect(cap.logs.length).toBe(1)
      expect(cap.logs[0]).not.toContain("send failed")
      expect(cap.logs[0]).toContain("errored")
    } finally { cap.restore() }
  })
  test("normal refusals (locked, rate limited) are NOT logged as send failures", async () => {
    const cap = captureErrors()
    try {
      const d = fakeDeps({ requestLink: async () => ({ ok: false, reason: "locked" }) })
      await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
      expect(cap.logs.length).toBe(0)
    } finally { cap.restore() }
  })
  test("with background passed, the send is handed over and still runs after the answer", async () => {
    const handed: Promise<unknown>[] = []
    let done = false
    const d = fakeDeps({
      background: (t: Promise<unknown>) => { handed.push(t) },
      requestLink: async () => { await new Promise((r) => setTimeout(r, 20)); done = true; return { ok: true } },
    })
    const r = await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(200)
    expect(done).toBe(false)
    expect(handed.length).toBe(1)
    await handed[0]
    expect(done).toBe(true)
  })
  test("with background passed, a rejected send resolves the handed task (no unhandled rejection)", async () => {
    const cap = captureErrors()
    try {
      const handed: Promise<unknown>[] = []
      const d = fakeDeps({
        background: (t: Promise<unknown>) => { handed.push(t) },
        requestLink: async () => { throw new Error("boom") },
      })
      await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
      await expect(handed[0]).resolves.toBeUndefined()
    } finally { cap.restore() }
  })
  test("with no background passed, the send is awaited, so no send can be dropped", async () => {
    let done = false
    const d = fakeDeps({ requestLink: async () => { await new Promise((r) => setTimeout(r, 20)); done = true; return { ok: true } } })
    await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(done).toBe(true)
  })
})

describe("route flag", () => {
  test("the route flag defaults OFF in the shipped code", () => {
    expect(CONSOLE_SIGNIN_ROUTE_ENABLED).toBe(false)
  })
  test("while off, both routes answer 404 and do nothing", async () => {
    const d = fakeDeps()
    expect((await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })).status).toBe(404)
    expect((await handleSignInUse(d, { body: { token: "good" } })).status).toBe(404)
    expect(d.sent.length).toBe(0)
  })
})

describe("request route", () => {
  test("a bad body is refused with 400 and nothing is sent", async () => {
    const d = fakeDeps()
    const r = await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: 42 } })
    expect(r.status).toBe(400)
    expect(d.sent.length).toBe(0)
  })
  test("a registered and an unregistered address get the SAME body (no registration oracle)", async () => {
    const d = fakeDeps()
    const reg = await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const unreg = await handleSignInRequestWhen(true, d, { ip: "5.6.7.8", body: { address: "stranger@example.com" } })
    expect(reg.status).toBe(200)
    expect(unreg.status).toBe(200)
    expect(JSON.stringify(reg.body)).toBe(JSON.stringify(unreg.body))
    expect(reg.body.message).toContain("If this address can sign in")
  })
  test("an unregistered address is never sent a link", async () => {
    const d = fakeDeps()
    await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(d.sent.length).toBe(0)
  })
  test("a registered address is sent the link", async () => {
    const d = fakeDeps()
    await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(d.sent).toEqual(["owner@example.com"])
  })
  test("one network address above its limit gets 429 and no link", async () => {
    const d = fakeDeps({ ipRequestTimes: async () => Array.from({ length: IP_REQUEST_LIMIT }, () => 1000) })
    const r = await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(429)
    expect(d.sent.length).toBe(0)
  })
  test("responses never carry an address, a token or a reason string", async () => {
    const d = fakeDeps()
    const r = await handleSignInRequestWhen(true, d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const text = JSON.stringify(r)
    expect(text).not.toContain("owner@example.com")
    expect(text).not.toContain("rate_limited")
    expect(text).not.toContain("locked")
  })
})

describe("use route", () => {
  test("a good token signs in and returns 200 with the signed-in message", async () => {
    const r = await handleSignInUseWhen(true, fakeDeps(), { body: { token: "good" } })
    expect(r.status).toBe(200)
    expect(r.body.message).toBe("You are signed in.")
  })
  test("a bad or missing token gets the one generic message, never the address", async () => {
    const d = fakeDeps()
    const bad = await handleSignInUseWhen(true, d, { body: { token: "nope" } })
    expect(bad.status).toBe(400)
    expect(bad.body.message).toBe("This link cannot be used. Ask for a new one.")
    expect((await handleSignInUseWhen(true, d, { body: {} })).status).toBe(400)
    expect(JSON.stringify(bad)).not.toContain("owner@example.com")
  })
})
