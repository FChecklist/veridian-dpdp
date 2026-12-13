// Sign-in route tests (P07 live wiring). Project: P07 (DPDP). Tests first; fake dependencies only.
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { CONSOLE_SIGNIN_ROUTE_ENABLED, handleSignInRequest, handleSignInUse, makeRouteHandlers, switchIsOn } from "./console-signin-route"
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
  test("a store error on the network claim gives the SAME 503 body and sends nothing, for a registered and an unregistered address", async () => {
    const { deps, sent } = requestDeps({
      claimIp: async () => {
        throw new Error("db down")
      },
    })
    const owner = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    const stranger = await requestCore(deps, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(owner).toEqual({ status: 503, body: { message: SAFE_DEFAULT_MESSAGE } })
    expect(stranger).toEqual(owner)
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
  test("a refused ADDRESS limit answers neutrally and sends nothing (the ordering itself is tested in the real service, console-signin-service.test.ts)", async () => {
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
    expect(Object.keys(r.body)).toEqual(["message"]) // the success body carries the message only (main test, restored)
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

// Restored checks (audit V, N3): constant logging for a failed send, the awaited path without a background hook, and no
// address, token or reason in any response.
describe("route checks restored after audit V", () => {
  test("a failed send is logged as one constant line with no address and no token", async () => {
    const logged: string[] = []
    const original = console.error
    console.error = (...args: unknown[]) => {
      logged.push(args.map(String).join(" "))
    }
    try {
      const { deps } = requestDeps({ requestLink: async () => ({ ok: false, reason: "send_failed" }) })
      await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    } finally {
      console.error = original
    }
    expect(logged.length).toBe(1)
    expect(logged[0]).toContain("sign-in link send failed")
    expect(logged.join(" ")).not.toContain("owner@example.com")
  })

  test("without a background hook the send is awaited before the answer comes back", async () => {
    let sent = false
    const { deps } = requestDeps({
      requestLink: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        sent = true
        return { ok: true }
      },
    })
    await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(sent).toBe(true)
  })

  test("no response carries an address, a token or an internal reason", async () => {
    const forbidden = ["owner@example.com", "token", "send_failed", "rate_limited", "global_rate_limited", "ip_rate_limited", "locked"]
    const scenarios: Array<Partial<RequestDeps>> = [
      {},
      { claimIp: async () => ({ ok: false, reason: "ip_rate_limited" }) },
      { claimSend: async () => ({ ok: false, reason: "global_rate_limited" }) },
      { requestLink: async () => ({ ok: false, reason: "send_failed" }) },
      { requestLink: async () => ({ ok: false, reason: "rate_limited" }) },
    ]
    for (const over of scenarios) {
      for (const address of ["owner@example.com", "stranger@example.com", "not-an-address"]) {
        const { deps } = requestDeps(over)
        const r = await requestCore(deps, { ip: "1.2.3.4", body: { address } })
        const text = JSON.stringify(r.body)
        for (const word of forbidden) expect(text).not.toContain(word)
      }
    }
  })
})

// Main's tests that had no equivalent at head (audit V3, item 1). Each one is restored here under the same behaviour.
describe("main route tests restored (audit V3)", () => {
  // Captures console.error for one call, so the logging rules can be checked without noise in the test output.
  async function captureErrors(run: () => Promise<unknown>): Promise<string[]> {
    const logged: string[] = []
    const original = console.error
    console.error = (...args: unknown[]) => {
      logged.push(args.map(String).join(" "))
    }
    try {
      await run()
    } finally {
      console.error = original
    }
    return logged
  }

  test("a null input is refused with 400, never thrown (request)", async () => {
    const { deps, sent, claimed } = requestDeps()
    const r = await requestCore(deps, null as never)
    expect(r.status).toBe(400)
    expect(sent).toEqual([])
    expect(claimed).toEqual([])
  })

  test("a null input is refused with 400, never thrown (use)", async () => {
    const { deps, calls } = linkDeps()
    const r = await consumeLinkCore(deps, undefined as never)
    expect(r.status).toBe(400)
    expect(calls).toEqual([])
  })

  test("a bad body is refused with 400 and nothing is sent", async () => {
    const { deps, sent } = requestDeps()
    const r = await requestCore(deps, { ip: "1.2.3.4", body: null })
    expect(r.status).toBe(400)
    const r2 = await requestCore(deps, { ip: "1.2.3.4", body: "not an object" })
    expect(r2.status).toBe(400)
    const r3 = await requestCore(deps, { ip: "1.2.3.4", body: { address: 42 } })
    expect(r3.status).toBe(400)
    expect(sent).toEqual([])
  })

  test("the 503 body is the constant and carries no error text", async () => {
    const { deps } = requestDeps({
      claimIp: async () => {
        throw new Error("db password is hunter2")
      },
    })
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r).toEqual({ status: 503, body: { message: SAFE_DEFAULT_MESSAGE } })
    expect(JSON.stringify(r)).not.toContain("hunter2")
  })

  test("a use whose lookup returns nothing gets a 400 neutral message", async () => {
    const { deps } = linkDeps({ useLink: async () => undefined as never })
    const r = await consumeLinkCore(deps, { ip: "1.2.3.4", body: { token: "t" } })
    expect(r).toEqual({ status: 400, body: { message: "This link cannot be used. Ask for a new one." } })
  })

  test("a rejected send call is logged with constant text, without the address, and the answer stays a neutral 200", async () => {
    const { deps } = requestDeps({
      requestLink: async () => {
        throw new Error("network down for owner@example.com")
      },
    })
    let r: { status: number; body: unknown } | undefined
    const logged = await captureErrors(async () => {
      r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    })
    expect(r?.status).toBe(200)
    expect(logged.length).toBe(1)
    expect(logged[0]).toContain("errored before a send was confirmed")
    expect(logged.join(" ")).not.toContain("owner@example.com")
    // The answer must be the SAME body an unregistered request gets (audit V5, item 3).
    const { deps: plain } = requestDeps()
    const unregistered = await requestCore(plain, { ip: "1.2.3.4", body: { address: "stranger@example.com" } })
    expect(r?.body).toEqual(unregistered.body)
  })

  test("a store or database error before the send logs its own text, never the send-failed text", async () => {
    const { deps } = requestDeps({
      requestLink: async () => {
        throw new Error("db down")
      },
    })
    const logged = await captureErrors(() => requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } }))
    expect(logged.join(" ")).toContain("errored before a send was confirmed")
    expect(logged.join(" ")).not.toContain("send failed")
  })

  test("normal refusals (locked, rate limited) are NOT logged as send failures", async () => {
    for (const reason of ["rate_limited", "locked"]) {
      const { deps } = requestDeps({ requestLink: async () => ({ ok: false, reason }) })
      const logged = await captureErrors(() => requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } }))
      expect(logged).toEqual([])
    }
  })
  test("with a background hook, a rejected send still resolves the handed task (no unhandled rejection)", async () => {
    const pending: Promise<unknown>[] = []
    const { deps } = requestDeps({
      background: (t) => void pending.push(t),
      requestLink: async () => {
        throw new Error("db down")
      },
    })
    await captureErrors(() => requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } }))
    expect(pending.length).toBe(1)
    await expect(Promise.all(pending)).resolves.toEqual([undefined])
  })
})

// Restored (audit W3, B1): only a boolean true switches the routes on. The wrappers use switchIsOn, so this rule is tested
// directly without a second flag seam.
describe("only a boolean true enables the route", () => {
  test("a boolean true is on; every other value is off", () => {
    expect(switchIsOn(true)).toBe(true)
    expect(switchIsOn("true")).toBe(false)
    expect(switchIsOn(1)).toBe(false)
    expect(switchIsOn("1")).toBe(false)
    expect(switchIsOn({})).toBe(false)
    expect(switchIsOn(undefined)).toBe(false)
  })
  test("the shipped constant is off through the same helper", () => {
    expect(switchIsOn(CONSOLE_SIGNIN_ROUTE_ENABLED)).toBe(false)
  })
})

// Restored from main (audit W4 blocker): the timing oracle. A send that never resolves must not hold the answer, for a
// registered address AND for an unregistered one. Raced against a timer, so a waiting answer fails the test.
describe("the answer does not wait for the mail (timing, audit W4)", () => {
  const notYet = () => new Promise<"not answered">((resolve) => setTimeout(() => resolve("not answered"), 200))

  test("a registered send that never resolves does not hold the response", async () => {
    const pending: Promise<unknown>[] = []
    const { deps } = requestDeps({
      background: (t) => void pending.push(t),
      requestLink: () => new Promise(() => {}),
    })
    const winner = await Promise.race([requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } }).then(() => "answered"), notYet()])
    expect(winner).toBe("answered")
  })

  test("an unregistered request whose background work never resolves does not hold the response", async () => {
    const pending: Promise<unknown>[] = []
    const { deps } = requestDeps({
      background: (t) => void pending.push(t),
      claimUnregistered: () => new Promise(() => {}),
    })
    const winner = await Promise.race([requestCore(deps, { ip: "1.2.3.4", body: { address: "stranger@example.com" } }).then(() => "answered"), notYet()])
    expect(winner).toBe("answered")
  })
})

// Restored from main (audit W4 blocker): with a background hook, the answer comes back BEFORE the send has finished, and the
// send still runs afterwards.
describe("the send runs after the answer (background hand-off, audit W4)", () => {
  test("with background passed, the send is handed over and still runs after the answer", async () => {
    let done = false
    const pending: Promise<unknown>[] = []
    const { deps } = requestDeps({
      background: (t) => void pending.push(t),
      requestLink: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        done = true
        return { ok: true }
      },
    })
    const r = await requestCore(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(200)
    expect(done).toBe(false)
    await Promise.all(pending)
    expect(done).toBe(true)
  })
})

// The wrappers with the switch forced on (audit W4): makeRouteHandlers(true) is the on-path wiring; the shipped handlers are
// built from the shipped constant, which is false. Nothing here changes the shipped value.
describe("the wrappers, switch on and switch off (audit W4)", () => {
  test("switch on: a registered request reaches the core, the send runs, and the answer is 200", async () => {
    const { deps, sent } = requestDeps()
    const r = await makeRouteHandlers(true).request(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(200)
    expect(sent).toEqual(["owner@example.com"])
  })
  test("switch on: a valid link reaches the core and is accepted (200)", async () => {
    const { deps } = linkDeps({ useLink: async () => ({ ok: true, address: "owner@example.com" }) })
    const r = await makeRouteHandlers(true).use(deps, { ip: "1.2.3.4", body: { token: "t" } })
    expect(r.status).toBe(200)
  })
  test("switch on with a non-boolean value (the string 'true') stays off: 404, nothing sent", async () => {
    const { deps, sent } = requestDeps()
    const r = await makeRouteHandlers("true").request(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })
    expect(r.status).toBe(404)
    expect(sent).toEqual([])
  })
  test("the shipped handlers answer 404 for both routes", async () => {
    const { deps, sent } = requestDeps()
    expect((await handleSignInRequest(deps, { ip: "1.2.3.4", body: { address: "owner@example.com" } })).status).toBe(404)
    const { deps: useDeps, calls } = linkDeps()
    expect((await handleSignInUse(useDeps, { ip: "1.2.3.4", body: { token: "t" } })).status).toBe(404)
    expect(sent).toEqual([])
    expect(calls).toEqual([])
  })
})

// The on/off seam (makeRouteHandlers) is for tests only. No production file may use it (audit W5).
describe("the switch seam stays out of production code (audit W5)", () => {
  test("no non-test file under dpdp-app/src or dpdp-app/functions mentions makeRouteHandlers, except the route module", () => {
    // Every production root: the app source, the Pages Functions, and the scripts (N2).
    const roots = [join(import.meta.dir, ".."), join(import.meta.dir, "..", "..", "functions"), join(import.meta.dir, "..", "..", "scripts")]
    const routeModule = join(import.meta.dir, "console-signin-route.ts") // the exact file, not a suffix match
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) {
          walk(path)
        } else if (/\.(ts|tsx|mjs)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) && path !== routeModule) {
          if (readFileSync(path, "utf8").includes("makeRouteHandlers")) offenders.push(path)
        }
      }
    }
    for (const root of roots) walk(root)
    expect(offenders).toEqual([])
  })
})

// The wrapper with the switch ON still refuses a null or a bad body with 400 and sends nothing (audit V6, N9).
describe("the wrapper with the switch on: null and bad bodies (audit V6 N9)", () => {
  test("a null input and a null or non-object body are refused with 400, and nothing is sent", async () => {
    const { deps, sent } = requestDeps()
    const on = makeRouteHandlers(true)
    expect((await on.request(deps, null as never)).status).toBe(400)
    expect((await on.request(deps, { ip: "1.2.3.4", body: null })).status).toBe(400)
    expect((await on.request(deps, { ip: "1.2.3.4", body: "text" })).status).toBe(400)
    expect(sent).toEqual([])
  })
  test("use with the switch on: a null input and a null body are refused with 400", async () => {
    const { deps, calls } = linkDeps()
    const on = makeRouteHandlers(true)
    expect((await on.use(deps, null as never)).status).toBe(400)
    expect((await on.use(deps, { ip: "1.2.3.4", body: null })).status).toBe(400)
    expect(calls).toEqual([])
  })
})

// The cores are reached only through the switch wrappers (audit V7): no production file may import requestCore or
// consumeLinkCore except the route module, which checks the switch first.
describe("requestCore and consumeLinkCore have one importer (audit V7)", () => {
  test("only console-signin-route.ts imports requestCore or consumeLinkCore", () => {
    const roots = [join(import.meta.dir, ".."), join(import.meta.dir, "..", "..", "functions"), join(import.meta.dir, "..", "..", "scripts")]
    const routeModule = join(import.meta.dir, "console-signin-route.ts")
    const importsCore = /import\s[^;]*?\b(requestCore|consumeLinkCore)\b[^;]*?from\s/
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.(ts|tsx|mjs)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) && path !== routeModule) {
          if (importsCore.test(readFileSync(path, "utf8"))) offenders.push(path)
        }
      }
    }
    for (const root of roots) walk(root)
    expect(offenders).toEqual([])
  })
})
