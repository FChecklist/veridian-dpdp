// Sign-in route tests (P07 live wiring). Project: P07 (DPDP). Tests first; fake dependencies only.
import { describe, expect, test } from "bun:test"
import { CONSOLE_SIGNIN_ROUTE_ENABLED, handleSignInRequest, handleSignInUse } from "./console-signin-route"
import { consumeLinkCore, NEUTRAL_REQUEST_MESSAGE, requestCore, SAFE_DEFAULT_MESSAGE, USE_IP_LIMIT, type RequestDeps, type UseDeps } from "./console-signin-route-core"

const NOW = 10_000_000
const LINK_VALID = "This link is valid. Console sign-in is not switched on yet."
const LINK_NOT_USABLE = "This link cannot be used. Ask for a new one."
const TOO_MANY = "Too many requests. Please try again later."

type Outcome = { ok: true } | { ok: false; reason: string }

function requestDeps(over: Partial<RequestDeps> = {}) {
  const sent: string[] = []
  const claimed: string[] = []
  const deps: RequestDeps = {
    now: () => NOW,
    registered: new Set(["owner@example.com"]),
    claimIp: async (ip) => {
      claimed.push(`ip:${ip}`)
      return { ok: true }
    },
    claimSend: async () => {
      claimed.push("send")
      return { ok: true }
    },
    claimUnregistered: async () => {
      claimed.push("unreg")
      return { ok: true }
    },
    // Like the service: the per-address check runs first, then the global ceiling is asked, then the send.
    requestLink: async (address, allowSend) => {
      claimed.push("address")
      if (!(await allowSend())) return { ok: false, reason: "global_rate_limited" }
      sent.push(address)
      return { ok: true }
    },
    ...over,
  }
  return { deps, sent, claimed }
}

function linkDeps(over: Partial<UseDeps> = {}) {
  const calls: string[] = []
  const deps: UseDeps = {
    now: () => NOW,
    claimUse: async (): Promise<Outcome> => ({ ok: true }),
    claimUseAll: async (): Promise<Outcome> => ({ ok: true }),
    useLink: async (token) => {
      calls.push(token)
      return { ok: false, reason: "unknown" }
    },
    ...over,
  }
  return { deps, calls }
}

describe("the switch", () => {
  test("the shipped switch is off", () => {
    expect(CONSOLE_SIGNIN_ROUTE_ENABLED).toBe(false)
  })
  test("with the switch off, request answers 404 and sends nothing", async () => {
    const { deps, sent, claimed } = requestDeps()
    const r = await handleSignInRequest(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(404)
    expect(sent).toEqual([])
    expect(claimed).toEqual([])
  })
  test("with the switch off, use answers 404 and reads nothing", async () => {
    const { deps, calls } = linkDeps()
    const r = await handleSignInUse(deps, { ip: "1.2.3.4", body: { token: "t" } })
    expect(r.status).toBe(404)
    expect(calls).toEqual([])
  })
})

describe("request rules", () => {
  test("a malformed address is refused before any counting", async () => {
    const { deps, claimed } = requestDeps()
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "not-an-address" } })
    expect(r.status).toBe(400)
    expect(claimed).toEqual([])
  })
  test("a missing or placeholder network address is refused (no shared bucket)", async () => {
    for (const ip of ["", "unknown", "   "]) {
      const { deps, sent } = requestDeps()
      const r = await requestCore(deps, { ip, body: { address: "owner@example.com" } })
      expect(r.status).toBe(503)
      expect(r.body.message).toBe(SAFE_DEFAULT_MESSAGE)
      expect(sent).toEqual([])
    }
  })
  test("a store error on the network claim is 503 and sends nothing", async () => {
    const { deps, sent } = requestDeps({
      claimIp: async () => {
        throw new Error("db down")
      },
    })
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(503)
    expect(sent).toEqual([])
  })
  test("a refused network claim is 429 for every address, registered or not", async () => {
    const refuse = requestDeps({ claimIp: async () => ({ ok: false, reason: "ip_rate_limited" }) })
    const a = await requestCore(refuse.deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const b = await requestCore(refuse.deps, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(a.status).toBe(429)
    expect(a).toEqual(b)
    expect(a.body.message).toBe(TOO_MANY)
    expect(refuse.sent).toEqual([])
  })
  test("an unregistered address gets the neutral answer, is not counted against the send ceiling, and is not mailed", async () => {
    const { deps, sent, claimed } = requestDeps()
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(r).toEqual({ status: 200, body: { message: NEUTRAL_REQUEST_MESSAGE } })
    expect(sent).toEqual([])
    expect(claimed).toEqual(["ip:1.2.3.4", "unreg"])
  })
  test("a registered address is counted against the ceiling and mailed once, with the same neutral answer", async () => {
    const { deps, sent, claimed } = requestDeps()
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "Owner@Example.com" } })
    expect(r).toEqual({ status: 200, body: { message: NEUTRAL_REQUEST_MESSAGE } })
    expect(sent).toEqual(["Owner@Example.com"])
    expect(claimed).toEqual(["ip:1.2.3.4", "address", "send"])
  })
  test("a refused send ceiling gives the SAME neutral answer and sends nothing (no oracle)", async () => {
    const { deps, sent } = requestDeps({ claimSend: async () => ({ ok: false, reason: "global_rate_limited" }) })
    const registeredAnswer = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const unknownAnswer = await requestCore(deps, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(registeredAnswer).toEqual(unknownAnswer)
    expect(sent).toEqual([])
  })
  test("a store error on the ceiling is the same neutral answer and sends nothing", async () => {
    const { deps, sent } = requestDeps({
      claimSend: async () => {
        throw new Error("db down")
      },
    })
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.body.message).toBe(NEUTRAL_REQUEST_MESSAGE)
    expect(sent).toEqual([])
  })
  test("a refused ADDRESS limit never uses a service-wide slot (per-address check comes first)", async () => {
    // The service refuses on the address limit before it asks for the ceiling: the ceiling must not be claimed.
    const { deps, sent, claimed } = requestDeps({
      requestLink: async () => {
        claimed.push("address")
        return { ok: false, reason: "rate_limited" }
      },
    })
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.body.message).toBe(NEUTRAL_REQUEST_MESSAGE)
    expect(claimed).not.toContain("send")
    expect(sent).toEqual([])
  })
  test("a failed send does not change the answer", async () => {
    const { deps } = requestDeps({ requestLink: async () => ({ ok: false, reason: "send_failed" }) })
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r).toEqual({ status: 200, body: { message: NEUTRAL_REQUEST_MESSAGE } })
  })
  test("a registered send is handed to the background hook and the answer is not held for it", async () => {
    const pending: Promise<unknown>[] = []
    const { deps, sent } = requestDeps({ background: (t) => void pending.push(t) })
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(200)
    await Promise.all(pending)
    expect(sent).toEqual(["owner@example.com"])
  })
})

describe("use rules", () => {
  test("a missing or placeholder network address is refused", async () => {
    const { deps, calls } = linkDeps()
    const r = await consumeLinkCore(deps, { ip: "unknown", body: { token: "t" } })
    expect(r.status).toBe(503)
    expect(calls).toEqual([])
  })
  test("a refused use claim is 429 and the link is not looked up", async () => {
    const { deps, calls } = linkDeps({ claimUse: async () => ({ ok: false, reason: "ip_rate_limited" }) })
    const r = await consumeLinkCore(deps, { ip: "1.2.3.4", body: { token: "t" } })
    expect(r.status).toBe(429)
    expect(calls).toEqual([])
  })
  test("a refused service-wide use ceiling is 429 and the link is not looked up", async () => {
    const { deps, calls } = linkDeps({ claimUseAll: async () => ({ ok: false, reason: "global_rate_limited" }) })
    const r = await consumeLinkCore(deps, { ip: "1.2.3.4", body: { token: "t" } })
    expect(r.status).toBe(429)
    expect(calls).toEqual([])
  })
  test("the use limit is a fixed number of uses per network address", () => {
    expect(USE_IP_LIMIT).toBe(60)
  })
  test("a missing token is 400", async () => {
    const { deps, calls } = linkDeps()
    const r = await consumeLinkCore(deps, { ip: "1.2.3.4", body: {} })
    expect(r.status).toBe(400)
    expect(calls).toEqual([])
  })
  test("a valid link is accepted with the honest message: no session is claimed, and the address is not echoed", async () => {
    const { deps } = linkDeps({ useLink: async () => ({ ok: true, address: "owner@example.com" }) })
    const r = await consumeLinkCore(deps, { ip: "1.2.3.4", body: { token: "t" } })
    expect(r.status).toBe(200)
    expect(r.body.message).toBe(LINK_VALID)
    expect(JSON.stringify(r.body)).not.toContain("owner@example.com")
    expect(r.body.message).not.toContain("signed in")
  })
  test("an unusable link is 400 with one message for every reason", async () => {
    for (const reason of ["used", "expired", "unknown", "locked"]) {
      const { deps } = linkDeps({ useLink: async () => ({ ok: false, reason }) })
      const r = await consumeLinkCore(deps, { ip: "1.2.3.4", body: { token: "t" } })
      expect(r).toEqual({ status: 400, body: { message: LINK_NOT_USABLE } })
    }
  })
  test("a failed lookup is the same neutral 400", async () => {
    const { deps } = linkDeps({
      useLink: async () => {
        throw new Error("db down")
      },
    })
    const r = await consumeLinkCore(deps, { ip: "1.2.3.4", body: { token: "t" } })
    expect(r.status).toBe(400)
    expect(r.body.message).toBe(LINK_NOT_USABLE)
  })
})
