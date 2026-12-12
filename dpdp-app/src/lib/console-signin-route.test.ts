// Console sign-in ROUTE handler (P07 PR 2). Tests first.
// Pure: a request object in, { status, body } out. Flag OFF by default: the handler answers 404 and does nothing.
// Nothing mounts it (no route). Responses never contain a token, a raw address, or a reason string.
import { describe, expect, test } from "bun:test"
import {
  CONSOLE_SIGNIN_ROUTE_ENABLED,
  handleSignInRequest,
  handleSignInUse,
  type RouteDeps,
} from "./console-signin-route"
import { IP_REQUEST_LIMIT } from "./console-guards"

function fakeDeps(over: Partial<RouteDeps> = {}): RouteDeps & { sent: string[] } {
  const sent: string[] = []
  const ipTimes = new Map<string, number[]>()
  const allTimes: number[] = []
  return {
    sent,
    enabled: true,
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
  } as never
}

describe("route flag", () => {
  test("the route flag defaults OFF in the shipped code", () => {
    expect(CONSOLE_SIGNIN_ROUTE_ENABLED).toBe(false)
  })
  test("while off, both routes answer 404 and do nothing", async () => {
    const d = fakeDeps({ enabled: false })
    expect((await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })).status).toBe(404)
    expect((await handleSignInUse(d, { body: { token: "good" } })).status).toBe(404)
    expect(d.sent.length).toBe(0)
  })
})

describe("request route", () => {
  test("a bad body is refused with 400 and nothing is sent", async () => {
    const d = fakeDeps()
    const r = await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: 42 } })
    expect(r.status).toBe(400)
    expect(d.sent.length).toBe(0)
  })
  test("a registered and an unregistered address get the SAME body (no registration oracle)", async () => {
    const d = fakeDeps()
    const reg = await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const unreg = await handleSignInRequest(d, { ip: "5.6.7.8", body: { address: "stranger@example.com" } })
    expect(reg.status).toBe(200)
    expect(unreg.status).toBe(200)
    expect(JSON.stringify(reg.body)).toBe(JSON.stringify(unreg.body))
    expect(reg.body.message).toContain("If this address can sign in")
  })
  test("an unregistered address is never sent a link", async () => {
    const d = fakeDeps()
    await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(d.sent.length).toBe(0)
  })
  test("a registered address is sent the link", async () => {
    const d = fakeDeps()
    await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(d.sent).toEqual(["owner@example.com"])
  })
  test("one network address above its limit gets 429 and no link", async () => {
    const d = fakeDeps({ ipRequestTimes: async () => Array.from({ length: IP_REQUEST_LIMIT }, () => 1000) })
    const r = await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(429)
    expect(d.sent.length).toBe(0)
  })
  test("responses never carry an address, a token or a reason string", async () => {
    const d = fakeDeps()
    const r = await handleSignInRequest(d, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const text = JSON.stringify(r)
    expect(text).not.toContain("owner@example.com")
    expect(text).not.toContain("rate_limited")
    expect(text).not.toContain("locked")
  })
})

describe("use route", () => {
  test("a good token signs in and returns 200 with the signed-in message", async () => {
    const r = await handleSignInUse(fakeDeps(), { body: { token: "good" } })
    expect(r.status).toBe(200)
    expect(r.body.message).toBe("You are signed in.")
  })
  test("a bad or missing token gets the one generic message, never the address", async () => {
    const d = fakeDeps()
    const bad = await handleSignInUse(d, { body: { token: "nope" } })
    expect(bad.status).toBe(400)
    expect(bad.body.message).toBe("This link cannot be used. Ask for a new one.")
    expect((await handleSignInUse(d, { body: {} })).status).toBe(400)
    expect(JSON.stringify(bad)).not.toContain("owner@example.com")
  })
})
