// Project DPDP, v0.6.1, CHG-DPDP-20261227-001, 27 Dec 2026.
// Purpose: tests of the payment test's rules against a stand-in Moneypenny (same answer shapes as moneypenny src/gamepay.js). No network, no money.
import { describe, expect, test } from "bun:test"
import { createHash, createHmac } from "node:crypto"
import { type Deps, handle, readLimited, testEmail } from "./logic.ts"
import { type MnpCall, mnpClient, sign } from "./mnp.ts"

const RUN = "0123456789ab"
const OWNER = "owner@example.com"
type Call = { method: string; path: string; body?: any }

/** A stand-in Moneypenny: one order, credited and spent once. */
function fakeMnp(over: { amount?: number; balance?: number } = {}) {
  const calls: Call[] = []
  let paid = false
  let creditings = 0
  const mnp: MnpCall = async (method, path, body: any) => {
    calls.push({ method, path, body })
    const url = new URL(path, "http://m")
    const cur = body?.currency ?? url.searchParams.get("currency") ?? "INR"
    const amount = over.amount ?? 100
    if (url.pathname === "/v1/game_pay/quote") {
      return { status: 200, body: { ok: true, balance: over.balance ?? 0, cost_credits: 100, to_buy: paid ? null : { credits: 100, currency: cur, amount_minor: amount } } }
    }
    if (url.pathname === "/v1/game_pay/start") {
      return { status: 200, body: { ok: true, status: "awaiting_payment", paid: false, order: { status: "awaiting_payment", credits: 100, currency: cur, amount_minor: amount, payframe: { key: "k", order_id: "order_1", amount, currency: cur } } } }
    }
    const order = { status: "paid", credits: 100 }
    if (paid) return { status: 200, body: { ok: true, paid: true, hold_id: "h1", order, payment: { already: true } } }
    paid = true
    creditings++
    return { status: 200, body: { ok: true, paid: true, hold_id: "h1", order, credited: 100, payment: { already: false } } }
  }
  return { mnp, calls, creditings: () => creditings }
}

const deps = (mnp: MnpCall | null, over: Partial<Deps> = {}): Deps => ({ enabled: true, mnp, owner: async () => ({ ok: true, email: OWNER }), newRunId: () => RUN, ...over })
const ids = { razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: "sig" }
const steps = (a: { body: any }) => (a.body.steps as { n: number; pass: boolean }[]).map((s) => [s.n, s.pass])

describe("gate", () => {
  test("switch off is 503 and Moneypenny is not called", async () => {
    const f = fakeMnp()
    expect((await handle("quote", "Bearer t", { currency: "INR" }, deps(f.mnp, { enabled: false }))).status).toBe(503)
    expect(f.calls.length).toBe(0)
  })
  test("no settings 503, no sign-in 401, not the owner 403", async () => {
    const f = fakeMnp()
    expect((await handle("quote", "Bearer t", { currency: "INR" }, deps(null))).status).toBe(503)
    expect((await handle("quote", "", { currency: "INR" }, deps(f.mnp))).status).toBe(401)
    for (const path of ["quote", "start", "confirm"]) {
      expect((await handle(path, "Bearer t", { currency: "INR" }, deps(f.mnp, { owner: async () => ({ ok: false, status: 403 }) }))).status).toBe(403)
    }
    expect(f.calls.length).toBe(0)
  })
})

for (const currency of ["INR", "USD"] as const) {
  test(`the whole chain in ${currency}: five server steps pass, credit added once, browser values ignored`, async () => {
    const f = fakeMnp()
    const q = await handle("quote", "Bearer t", { currency }, deps(f.mnp))
    expect(q.body.order_ref).toBe(`DPDPT-${currency}-${RUN}`)
    expect(steps(q)).toEqual([[1, true]])
    const s = await handle("start", "Bearer t", { order_ref: q.body.order_ref, item: "other", product: "other", credits: 1, email: "x@y.com", currency: "EUR" }, deps(f.mnp))
    expect(steps(s)).toEqual([[2, true]])
    expect((s.body.opts as any).amount).toBe(100)
    expect(f.calls.find((c) => c.path === "/v1/game_pay/start")!.body).toEqual({ order_ref: q.body.order_ref, product: "dpdp", item: "rs1_test", email: `owner+dpdpt-${RUN}@example.com`, credits: 100, currency })
    const first = await handle("confirm", "Bearer t", { order_ref: q.body.order_ref, ...ids }, deps(f.mnp))
    const again = await handle("confirm", "Bearer t", { order_ref: q.body.order_ref, ...ids }, deps(f.mnp))
    for (const c of [first, again]) expect(steps(c)).toEqual([[4, true], [5, true], [6, true]])
    expect(f.creditings()).toBe(1)
  })
}

describe("failures", () => {
  test("a wrong price fails step 1 and no order is opened", async () => {
    const f = fakeMnp({ amount: 3400 })
    expect(steps(await handle("quote", "Bearer t", { currency: "USD" }, deps(f.mnp)))).toEqual([[1, false]])
    const s = await handle("start", "Bearer t", { order_ref: `DPDPT-USD-${RUN}` }, deps(f.mnp))
    expect(steps(s)).toEqual([[1, false]])
    expect(s.body.opts).toBeUndefined()
    expect(f.calls.some((c) => c.method === "POST")).toBe(false)
  })
  test("a balance left over fails step 1", async () => {
    expect(steps(await handle("quote", "Bearer t", { currency: "INR" }, deps(fakeMnp({ balance: 100 }).mnp)))).toEqual([[1, false]])
  })
  test("steps 5 and 6 never pass when the credit step failed", async () => {
    // Moneypenny says the item is paid and the balance is 0, but no credit was added: nothing after step 4 may pass.
    const noCredit: MnpCall = async (method) => ({ status: 200, body: method === "GET" ? { ok: true, balance: 0 } : { ok: true, paid: true, hold_id: "h1", credited: 0 } })
    const c = await handle("confirm", "Bearer t", { order_ref: `DPDPT-INR-${RUN}`, ...ids }, deps(noCredit))
    expect(steps(c)).toEqual([[4, false], [5, false], [6, false]])
    expect((c.body.steps as any)[2].detail).toContain("step 4 failed")
  })
  test("step 6 does not pass when the credit was not spent", async () => {
    const unspent: MnpCall = async (method) => ({ status: 200, body: method === "GET" ? { ok: true, balance: 0 } : { ok: true, paid: false, credited: 100 } })
    expect(steps(await handle("confirm", "Bearer t", { order_ref: `DPDPT-INR-${RUN}`, ...ids }, deps(unspent)))).toEqual([[4, true], [5, false], [6, false]])
  })
  test("payer mismatch, and no answer at all", async () => {
    const refuse: MnpCall = async () => ({ status: 409, body: { ok: false, error: { code: "payer_mismatch" } } })
    const c = await handle("confirm", "Bearer t", { order_ref: `DPDPT-INR-${RUN}`, ...ids }, deps(refuse))
    expect(steps(c)).toEqual([[4, false], [5, false], [6, false]])
    expect((c.body.steps as any)[0].detail).toContain("payer_mismatch")
    const dead: MnpCall = async () => { throw new Error("down") }
    expect(steps(await handle("quote", "Bearer t", { currency: "INR" }, deps(dead)))).toEqual([[1, false]])
  })
  test("bad currency, bad reference, missing ids", async () => {
    const f = fakeMnp()
    expect((await handle("quote", "Bearer t", { currency: "EUR" }, deps(f.mnp))).status).toBe(400)
    expect((await handle("start", "Bearer t", { order_ref: "GAME-tambola-abc" }, deps(f.mnp))).status).toBe(400)
    expect((await handle("confirm", "Bearer t", { order_ref: `DPDPT-INR-${RUN}` }, deps(f.mnp))).status).toBe(400)
    expect(f.calls.length).toBe(0)
  })
})

test("the test address is the owner's own mailbox with a tag per run, at most 64 characters before the @", () => {
  expect(testEmail("Owner+x@Example.com", RUN)).toBe(`owner+dpdpt-${RUN}@example.com`)
  expect(testEmail(`${"a".repeat(64)}@example.com`, RUN)!.split("@")[0].length).toBe(64)
})

test("a request over the limit is refused without reading all of it", async () => {
  const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request("https://x.test/", { method: "POST", body, headers })
  expect(await readLimited(post('{"a":1}'), 4096)).toBe('{"a":1}')
  expect(await readLimited(post("x", { "content-length": "5000" }), 4096)).toBeNull()
  let pulls = 0
  const endless = new ReadableStream({ pull: (c) => { pulls++; c.enqueue(new Uint8Array(1024)) } })
  expect(await readLimited(post(endless), 4096)).toBeNull()
  expect(pulls).toBeLessThan(10)
})

test("signature matches Moneypenny's rule and the headers are sent", async () => {
  const parts = { ts: "1", nonce: "n", method: "post", path: "/v1/game_pay/start", body: "{}", idem: "i" }
  const want = createHmac("sha256", "test-only").update(["1", "n", "POST", parts.path, createHash("sha256").update("{}").digest("hex"), "i"].join("\n")).digest("hex")
  expect(await sign("test-only", parts)).toBe(want)
  let seen: any
  const call = mnpClient({ url: "https://m.example/", keyId: "mk_1", secret: "test-only" }, (async (u: any, init: any) => { seen = { u, init }; return new Response("{}") }) as unknown as typeof fetch)
  await call("POST", "/v1/game_pay/start", { a: 1 })
  expect(seen.u).toBe("https://m.example/v1/game_pay/start")
  const h = seen.init.headers
  expect(h["x-mnp-signature"]).toBe(await sign("test-only", { ts: h["x-mnp-timestamp"], nonce: h["x-mnp-nonce"], method: "POST", path: "/v1/game_pay/start", body: seen.init.body, idem: h["idempotency-key"] }))
})
