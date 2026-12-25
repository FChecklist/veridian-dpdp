/// <reference types="bun-types" />
// Project: DPDP (P07). Change ID: CHG-DPDP-20261225-003. Date: 2026-12-25.
// Purpose: run the real dpdp-pay handler for /verify, with the database and the network replaced, for a newer and an older app.
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test"
import { PAYMENT_UNCONFIRMED } from "./logic"

mock.module("npm:@supabase/supabase-js@2", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }))

let handler: (req: Request) => Promise<Response>
const realFetch = globalThis.fetch
const g = globalThis as unknown as { Deno?: unknown }
const realDeno = g.Deno

beforeAll(async () => {
  const env: Record<string, string> = { PAY_SERVICE_KEY: "test-key", PAY_SERVICE_URL: "https://pay.example.test", SUPABASE_URL: "https://db.example.test" }
  g.Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h } }
  await import("./index.ts")
})
afterAll(() => { g.Deno = realDeno; globalThis.fetch = realFetch })

const signed = { razorpay_order_id: "order_Test123", razorpay_payment_id: "pay_Test123", razorpay_signature: "a".repeat(64) }
async function verify(centralStatus: number, extra: Record<string, unknown>) {
  globalThis.fetch = (async () => new Response("{}", { status: centralStatus })) as unknown as typeof fetch
  const res = await handler(new Request("https://db.example.test/functions/v1/dpdp-pay/verify", { method: "POST", body: JSON.stringify({ ...signed, ...extra }) }))
  return { status: res.status, body: (await res.json()) as { error?: string } }
}

describe("/dpdp-pay/verify wording", () => {
  test.each([[400, 400], [404, 400], [500, 502]])("central %i: the newer app gets the sentence, with the same status", async (central, status) => {
    expect(await verify(central, { oneMessage: true })).toEqual({ status, body: { error: PAYMENT_UNCONFIRMED } })
  })

  test("an app built earlier keeps the texts its screens can explain", async () => {
    expect((await verify(500, {})).body.error).toBe("We could not reach the payment service to confirm. Your payment is safe; check again in a minute.")
    expect((await verify(404, {})).body.error).toBe("The payment details did not match the order.")
  })
})
