// Console sign-in SERVER LOGIC (P07 module 1 part 2). Tests first.
// The handler talks to an injected store, so the same logic runs in tests (in memory) and on the
// server (a database). The database must do the single-use step as ONE atomic update:
//   UPDATE ... SET used = true WHERE token_hash = $1 AND used = false RETURNING ...
// Nothing here writes to any live database. Tokens and raw e-mail addresses are never logged.
import { describe, expect, test } from "bun:test"
import { requestSignInLink, consumeSignInLink, type SigninStore, type LinkRecord, type ServiceDeps, type AuditEvent } from "./console-signin-service"
import { LINK_REQUEST_LIMIT, SIGNIN_FAILURE_LIMIT, LINK_TTL_MS } from "./console-auth"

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
    async listRequestTimes(k) { return [...(requests.get(k) ?? [])] },
    async recordRequest(k, at) { requests.set(k, [...(requests.get(k) ?? []), at]) },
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
