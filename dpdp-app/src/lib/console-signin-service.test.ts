// Console sign-in SERVER LOGIC (P07 module 1 part 2). Tests first.
// The handler talks to an injected store, so the same logic runs in tests (in memory) and on the
// server (a database). The database must do the single-use step as ONE atomic update:
//   UPDATE ... SET used = true WHERE token_hash = $1 AND used = false RETURNING ...
// Nothing here writes to any live database. Tokens and raw e-mail addresses are never logged.
import { describe, expect, test } from "bun:test"
import { requestSignInLink, consumeSignInLink, type SigninStore, type LinkRecord, type ServiceDeps, type AuditEvent } from "./console-signin-service"
import { LINK_REQUEST_LIMIT, LINK_REQUEST_WINDOW_MS, SIGNIN_FAILURE_LIMIT, SIGNIN_LOCK_MS, LINK_TTL_MS } from "./console-auth"

// Test-only stand-ins. Production uses SHA-256 for the hash and a CSPRNG for tokens.
// Ordinal hash for tests: stable per input, and it does not reveal the input text (so an audit
// line that hashes an address can be checked for leaks).
const seen = new Map<string, string>()
const hash = (s: string) => {
  if (!seen.has(s)) seen.set(s, `h${seen.size}`)
  return seen.get(s) as string
}
let counter = 0
const newToken = () => `TOK${++counter}-secret`
const newId = () => `id${counter}`

type MemStore = SigninStore & { links: Map<string, LinkRecord>; audit: AuditEvent[]; sent: Array<{ to: string; token: string }> }

function memoryStore(): MemStore {
  const requests = new Map<string, number[]>()
  const failures = new Map<string, number[]>()
  const links = new Map<string, LinkRecord>()
  const audit: AuditEvent[] = []
  const sent: Array<{ to: string; token: string }> = []
  return {
    links,
    audit,
    sent,
    // Atomic in memory: the check and the record happen in one synchronous step (as the database does in one statement).
    async claimRequestSlot(k, at) {
      const inWindow = (requests.get(k) ?? []).filter((t) => at - t <= LINK_REQUEST_WINDOW_MS && at >= t)
      if (inWindow.length >= LINK_REQUEST_LIMIT) return false
      requests.set(k, [...inWindow, at])
      return true
    },
    async listFailureTimes(k) { return [...(failures.get(k) ?? [])] },
    async recordFailure(k, at) { failures.set(k, [...(failures.get(k) ?? []), at]) },
    async insertLink(link) { links.set(link.tokenHash, { ...link }) },
    async findLink(tokenHash) { const l = links.get(tokenHash); return l ? { ...l } : null },
    // Compare-and-set in one step: only the first caller sees used === false (the atomic UPDATE).
    async markUsedIfUnused(tokenHash) {
      const l = links.get(tokenHash)
      if (!l || l.used) return null
      l.used = true
      return { ...l }
    },
    async audit_event(e) { audit.push(e) },
    // Atomic: no await inside, so two calls can never both see room under the limit (one JS turn each).
    async claimKeySlot(key, atMs, limit, windowMs) {
      const inWin = (requests.get(key) ?? []).filter((x) => x >= atMs - windowMs)
      if (inWin.length >= limit) return { ok: false, reason: "rate_limited" }
      requests.set(key, [...inWin, atMs])
      return { ok: true }
    },
  }
}

function deps(store: MemStore, now: () => number): ServiceDeps {
  return {
    store,
    now,
    hash,
    newToken,
    newId,
    send: async (to, token) => { store.sent.push({ to, token }) },
  }
}

const MIN = 60_000

describe("requesting a sign-in link", () => {
  test("sends the link to the exact address typed, not to the rate-limit key", async () => {
    const s = memoryStore()
    expect(await requestSignInLink(deps(s, () => 1000), "A+news@Example.com")).toEqual({ ok: true })
    expect(s.sent.length).toBe(1)
    expect(s.sent[0].to).toBe("a+news@example.com")
  })

  test("stores only the hash of the token, never the token itself", async () => {
    const s = memoryStore()
    await requestSignInLink(deps(s, () => 1000), "a@example.com")
    const stored = [...s.links.values()][0]
    expect(stored.tokenHash).toBe(hash(s.sent[0].token))
    expect(JSON.stringify([...s.links.values()])).not.toContain(s.sent[0].token)
  })

  test("the rate limit allows five requests and refuses the sixth, across plus-aliases", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    for (let i = 0; i < LINK_REQUEST_LIMIT; i++) {
      expect(await requestSignInLink(d, `a+${i}@example.com`)).toEqual({ ok: true })
    }
    expect(await requestSignInLink(d, "a+99@example.com")).toEqual({ ok: false, reason: "rate_limited" })
    expect(s.sent.length).toBe(LINK_REQUEST_LIMIT)
  })

  test("an address locked by failed uses gets no new link", async () => {
    const s = memoryStore()
    for (const t of [0, 1000, 2000, 3000, 4000]) await s.recordFailure("a@example.com", t)
    expect(await requestSignInLink(deps(s, () => 5000), "a@example.com")).toEqual({ ok: false, reason: "locked" })
    expect(s.sent.length).toBe(0)
  })

  test("an invalid address is refused and nothing is sent", async () => {
    const s = memoryStore()
    expect(await requestSignInLink(deps(s, () => 1000), "" as never)).toEqual({ ok: false, reason: "invalid_address" })
    expect(await requestSignInLink(deps(s, () => 1000), 42 as never)).toEqual({ ok: false, reason: "invalid_address" })
    expect(s.sent.length).toBe(0)
  })
})

describe("using a sign-in link", () => {
  test("a fresh link works once and returns the exact address", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    await requestSignInLink(d, "a@example.com")
    const token = s.sent[0].token
    expect(await consumeSignInLink(d, token)).toEqual({ ok: true, address: "a@example.com" })
    expect(await consumeSignInLink(d, token)).toEqual({ ok: false, reason: "already_used" })
  })

  test("two simultaneous uses of one link: exactly one succeeds (atomic single use)", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    await requestSignInLink(d, "a@example.com")
    const token = s.sent[0].token
    const results = await Promise.all([consumeSignInLink(d, token), consumeSignInLink(d, token)])
    expect(results.filter((r) => r.ok).length).toBe(1)
  })

  test("an expired link is refused and the failure is logged against the address", async () => {
    const s = memoryStore()
    let now = 1000
    const d = deps(s, () => now)
    await requestSignInLink(d, "a@example.com")
    const token = s.sent[0].token
    now = 1000 + LINK_TTL_MS + 1
    expect(await consumeSignInLink(d, token)).toEqual({ ok: false, reason: "expired" })
    expect((await s.listFailureTimes("a@example.com")).length).toBe(1)
  })

  test("an unknown token is refused without a crash", async () => {
    const s = memoryStore()
    expect(await consumeSignInLink(deps(s, () => 1000), "no-such-token")).toEqual({ ok: false, reason: "unknown" })
  })

  test("five failed uses lock the address, and the lock ends 15 minutes after the fifth", async () => {
    const s = memoryStore()
    let now = 0
    const d = deps(s, () => now)
    // Five expired links for one address. Each failed use is logged.
    for (let i = 0; i < SIGNIN_FAILURE_LIMIT; i++) {
      now = i * 1000
      await requestSignInLink(d, "victim@example.com")
    }
    now = LINK_TTL_MS + 10_000
    for (const x of s.sent) await consumeSignInLink(d, x.token)
    const lockedAt = LINK_TTL_MS + 10_000
    expect(await requestSignInLink(d, "victim@example.com")).toEqual({ ok: false, reason: "locked" })
    expect(await consumeSignInLink(d, s.sent[0].token)).toEqual({ ok: false, reason: "locked" })
    now = lockedAt + 16 * MIN
    expect(await requestSignInLink(d, "victim@example.com")).toEqual({ ok: true })
  })
})

describe("hardening (audit A and B on dd5da16)", () => {
  test("concurrent requests cannot exceed the limit: 10 at once gives exactly LINK_REQUEST_LIMIT links", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => requestSignInLink(d, `a+${i}@example.com`)))
    expect(results.filter((r) => r.ok).length).toBe(LINK_REQUEST_LIMIT)
    expect(s.sent.length).toBe(LINK_REQUEST_LIMIT)
  })

  test("addresses with commas, line breaks, a second @, or a bare plus-tag are refused", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    // Each form below has exactly one "@" where possible, so each check is pinned on its own (audit A).
    const bad = [
      "victim@x.com,attacker@y.com", "a\r\nBcc: x@y.com@z.com", "a@b@c.com", "+x@e.com", "a@nodot", "", " a@x.com", "a@x.com\n",
      "a,b@x.com", "a;b@x.com", "a<b@x.com", "a\tb@x.com", "a\rb@x.com", "a\x7fb@x.com",
      "a..b@x.com", ".a@x.com", "a.@x.com", "x@x..com", "a@-x.com", "a@[1.2.3.4]", "a@127.0.0.1", "a@x",
      "\u212A@x.com", "a\u200b@x.com", "a@x.com\u202e", "\u0430@x.com", "a".repeat(65) + "@x.com",
    ]
    for (const badAddress of bad) {
      expect(await requestSignInLink(d, badAddress as never)).toEqual({ ok: false, reason: "invalid_address" })
    }
    expect(s.sent.length).toBe(0)
    expect(await requestSignInLink(d, "A+news@Example.com")).toEqual({ ok: true })
  })

  test("the lock ends exactly 15 minutes after the tripping failure", async () => {
    const s = memoryStore()
    for (const t of [0, 1000, 2000, 3000, 4000]) await s.recordFailure("a@example.com", t)
    const lockEnd = 4000 + SIGNIN_LOCK_MS
    expect(await requestSignInLink(deps(s, () => lockEnd - 1), "a@example.com")).toEqual({ ok: false, reason: "locked" })
    expect(await requestSignInLink(deps(s, () => lockEnd), "a@example.com")).toEqual({ ok: true })
  })

  test("a plus-alias or other case is still locked by the same person's failures", async () => {
    const s = memoryStore()
    for (const t of [0, 1000, 2000, 3000, 4000]) await s.recordFailure("a@example.com", t)
    const now = 5000
    expect(await requestSignInLink(deps(s, () => now), "A+1@Example.com")).toEqual({ ok: false, reason: "locked" })
  })

  test("a link used once counts a failure when it is used again", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    await requestSignInLink(d, "a@example.com")
    const token = s.sent[0].token
    await consumeSignInLink(d, token)
    await consumeSignInLink(d, token)
    expect((await s.listFailureTimes("a@example.com")).length).toBe(1)
  })

  test("the losing caller of a two-way race records a failure and gets already_used", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    await requestSignInLink(d, "a@example.com")
    const token = s.sent[0].token
    const results = await Promise.all([consumeSignInLink(d, token), consumeSignInLink(d, token)])
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "already_used" }])
    expect((await s.listFailureTimes("a@example.com")).length).toBe(1)
  })

  test("a token that is not a string is refused without a throw", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    expect(await consumeSignInLink(d, undefined)).toEqual({ ok: false, reason: "unknown" })
    expect(await consumeSignInLink(d, { x: 1 })).toEqual({ ok: false, reason: "unknown" })
    expect(await consumeSignInLink(d, "")).toEqual({ ok: false, reason: "unknown" })
  })

  test("an unknown token is audited with a hashed actor, never the word none and never the token", async () => {
    const s = memoryStore()
    await consumeSignInLink(deps(s, () => 1000), "guessed-token-value")
    const last = s.audit[s.audit.length - 1]
    expect(last.kind).toBe("signin_unknown_link")
    expect(last.actor).not.toBe("none")
    expect(JSON.stringify(s.audit)).not.toContain("guessed-token-value")
  })
})

describe("failed send is audited (mounting PR: must-fix a)", () => {
  test("a refused send writes signin_link_failed, returns send_failed, and writes no signin_link_sent", async () => {
    const store = memoryStore()
    const d: ServiceDeps = { ...deps(store, () => 1000), send: async () => { throw new Error("smtp down") } }
    const r = await requestSignInLink(d, "owner@example.com")
    expect(r).toEqual({ ok: false, reason: "send_failed" })
    expect(store.audit.map((e) => e.kind)).toEqual(["signin_link_failed"])
  })
  test("the audit line of a failed send carries no token and no raw address", async () => {
    const store = memoryStore()
    const d: ServiceDeps = { ...deps(store, () => 1000), send: async () => { throw new Error("smtp down for owner@example.com") } }
    await requestSignInLink(d, "owner@example.com")
    const text = JSON.stringify(store.audit)
    expect(text).not.toContain("owner@example.com")
    expect(text).not.toContain("TOK")
  })
})

describe("audit lines (no tokens, no raw e-mail)", () => {
  test("audit events carry kind, a hashed actor and time; never the token or the address", async () => {
    const s = memoryStore()
    const d = deps(s, () => 1000)
    await requestSignInLink(d, "secret.person@example.com")
    await consumeSignInLink(d, s.sent[0].token)
    const text = JSON.stringify(s.audit)
    expect(s.audit.length).toBeGreaterThan(0)
    expect(text).not.toContain(s.sent[0].token)
    expect(text).not.toContain("secret.person")
    expect(text).not.toContain("example.com")
  })
})

// LIMIT: this describe runs against the in-memory store, whose claim has no awaits and no database lock, so it proves the
// service logic under parallel calls, NOT the SQL lock. The SQL lock is tested with fake SQL in console-signin-store.test.ts and and will be tested on a real Postgres when P-PG is run (the check has not been run yet).
describe("concurrency (in-memory store only: the SQL lock is NOT exercised here)", () => {
  test("30 parallel requests on one key with a limit of 20 give exactly 20 accepted", async () => {
    const store = memoryStore()
    const results = await Promise.all(Array.from({ length: 30 }, () => store.claimKeySlot("ip:x", 1000, 20, LINK_REQUEST_WINDOW_MS)))
    expect(results.filter((r) => r.ok).length).toBe(20)
  })
  test("the keys are independent: a full IP key does not block another IP", async () => {
    const store = memoryStore()
    for (let i = 0; i < 20; i++) await store.claimKeySlot("ip:a", 1000, 20, LINK_REQUEST_WINDOW_MS)
    expect((await store.claimKeySlot("ip:a", 1000, 20, LINK_REQUEST_WINDOW_MS)).ok).toBe(false)
    expect((await store.claimKeySlot("ip:b", 1000, 20, LINK_REQUEST_WINDOW_MS)).ok).toBe(true)
  })
})

// SW-2: refusal audit rows are capped by the host. When the cap is used up the refusal still happens, but no row is written.
describe("refusal audit cap (SW-2)", () => {
  test("with the cap used up, a refused link is still refused and writes no refusal row", async () => {
    const store = memoryStore()
    const d: ServiceDeps = { ...deps(store, () => 1_000_000), allowRefusalAudit: async () => false }
    const r = await consumeSignInLink(d, "no-such-token-value-1234567890")
    expect(r).toEqual({ ok: false, reason: "unknown" })
    expect(store.audit.some((e) => e.kind === "signin_unknown_link")).toBe(false)
  })
  test("with room under the cap, the refusal row is written", async () => {
    const store = memoryStore()
    const d: ServiceDeps = { ...deps(store, () => 1_000_000), allowRefusalAudit: async () => true }
    await consumeSignInLink(d, "no-such-token-value-1234567890")
    expect(store.audit.some((e) => e.kind === "signin_unknown_link")).toBe(true)
  })
})

// The real service with fake stores (audit V6 B1). The ceiling is a spy here, not a route-level stub: the order and the
// "sends nothing" rules are the service's own code (requestSignInLink, around its allowSend call).
describe("the service: per-address limit first, then the service-wide ceiling", () => {
  test("a refused address limit never asks the ceiling", async () => {
    const store = memoryStore()
    const asked: string[] = []
    const d: ServiceDeps = { ...deps(store, () => 1_000_000), allowSend: async () => { asked.push("ceiling"); return true } }
    for (let i = 0; i < LINK_REQUEST_LIMIT; i++) expect((await requestSignInLink(d, "a@example.com")).ok).toBe(true)
    asked.length = 0
    const r = await requestSignInLink(d, "a@example.com")
    expect(r).toEqual({ ok: false, reason: "rate_limited" })
    expect(asked).toEqual([])
  })

  test("a refused ceiling sends nothing and stores no link", async () => {
    const store = memoryStore()
    const d: ServiceDeps = { ...deps(store, () => 1_000_000), allowSend: async () => false }
    const r = await requestSignInLink(d, "a@example.com")
    expect(r).toEqual({ ok: false, reason: "global_rate_limited" })
    expect(store.sent).toEqual([])
    expect(store.links.size).toBe(0)
  })

  test("the order is: the address check, then the ceiling once, then the send", async () => {
    const store = memoryStore()
    const order: string[] = []
    const d: ServiceDeps = {
      ...deps(store, () => 1_000_000),
      allowSend: async () => {
        order.push("ceiling")
        return true
      },
      send: async (to, token) => {
        order.push("send")
        store.sent.push({ to, token })
      },
    }
    const r = await requestSignInLink(d, "a@example.com")
    expect(r.ok).toBe(true)
    expect(order).toEqual(["ceiling", "send"])
  })
})

// A locked address never asks the service-wide ceiling (audit V7): the lock is checked before the address claim, and the
// ceiling comes after that, so a locked address cannot use a global slot.
describe("a locked address never asks the ceiling (audit V7)", () => {
  test("a locked address is refused before the ceiling is asked, and nothing is sent", async () => {
    const s = memoryStore()
    for (const t of [0, 1000, 2000, 3000, 4000]) await s.recordFailure("a@example.com", t)
    const asked: string[] = []
    const d: ServiceDeps = { ...deps(s, () => 5000), allowSend: async () => { asked.push("ceiling"); return true } }
    expect(await requestSignInLink(d, "a@example.com")).toEqual({ ok: false, reason: "locked" })
    expect(asked).toEqual([])
    expect(s.sent.length).toBe(0)
  })
})

// The lock check runs before the rate-limit claim (audit W10): a locked address must consume no rate-limit slot.
describe("the lock check runs before the rate-limit claim (audit W10)", () => {
  test("a locked address consumes no rate-limit slot", async () => {
    const s = memoryStore()
    for (const t of [0, 1000, 2000, 3000, 4000]) await s.recordFailure("a@example.com", t)
    let claims = 0
    const original = s.claimRequestSlot.bind(s)
    s.claimRequestSlot = async (key: string, at: number) => {
      claims++
      return original(key, at)
    }
    expect(await requestSignInLink(deps(s, () => 5000), "a@example.com")).toEqual({ ok: false, reason: "locked" })
    expect(claims).toBe(0)
  })
})
