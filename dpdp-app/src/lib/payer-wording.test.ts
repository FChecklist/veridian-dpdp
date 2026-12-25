/// <reference types="bun-types" />
// Project: DPDP (P07). Change ID: CHG-DPDP-20261225-003. Date: 2026-12-25.
// Purpose: when the server does not confirm a payment after Razorpay's window, the app says the one agreed sentence.
import { afterEach, describe, expect, test } from "bun:test"
import { PAYMENT_UNCONFIRMED as SERVER } from "../../../supabase/functions/dpdp-pay/logic"
import { confirmOnlinePayment } from "./api"
import { PAYMENT_UNCONFIRMED } from "./payer-wording"

const realFetch = globalThis.fetch
const realTimeout = globalThis.setTimeout
afterEach(() => { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout })

const signed = { razorpay_order_id: "order_Test1", razorpay_payment_id: "pay_Test1", razorpay_signature: "sig" }
let sent: unknown
const answer = (status: number, body: unknown) => {
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body))
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch
}

describe("what a payer reads after the payment window", () => {
  test("the app and the server use the same words", () => {
    expect(SERVER).toBe(PAYMENT_UNCONFIRMED)
  })

  test.each([400, 402, 403, 409, 413, 500, 503])("a %i answer shows the sentence and the payment ID, not the server's text", async (status) => {
    answer(status, { error: "some other text" })
    expect(await confirmOnlinePayment(signed)).toEqual({ ok: false, error: `${PAYMENT_UNCONFIRMED} Payment ID: pay_Test1` })
    expect(sent).toEqual({ ...signed, oneMessage: true })
  })

  test.each([202, 502])("a %i answer that never settles ends with the same sentence", async (status) => {
    globalThis.setTimeout = ((fn: () => void) => { fn(); return 0 }) as unknown as typeof setTimeout // skip the waits
    answer(status, {})
    expect(await confirmOnlinePayment(signed)).toEqual({ ok: false, error: `${PAYMENT_UNCONFIRMED} Payment ID: pay_Test1` })
  })

  test("a confirmed payment is still reported as paid", async () => {
    answer(200, { ok: true })
    expect(await confirmOnlinePayment(signed)).toEqual({ ok: true })
  })
})
