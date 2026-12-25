/// <reference types="bun-types" />
// Project: DPDP (P07). Change ID: CHG-DPDP-20261225-003. Date: 2026-12-25.
// Purpose: after Razorpay's window finishes, every way of not confirming a payment shows the same agreed sentence.
import { afterEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PAYMENT_UNCONFIRMED as SERVER } from "../../../supabase/functions/dpdp-pay/logic"
import { confirmOnlinePayment } from "./api"
import { PAYMENT_UNCONFIRMED } from "./payer-wording"

const APP = join(import.meta.dir, "..", "..")
const realFetch = globalThis.fetch
const realTimeout = globalThis.setTimeout
afterEach(() => { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout })

const signed = { razorpay_order_id: "order_Test1", razorpay_payment_id: "pay_Test1", razorpay_signature: "sig" }
const answer = (status: number, body: unknown) => {
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
}

describe("what a payer reads after the payment window", () => {
  test("the app and the server use the same words, and never say nothing was charged", () => {
    expect(SERVER).toBe(PAYMENT_UNCONFIRMED)
    expect(PAYMENT_UNCONFIRMED).toContain("Please do not pay again.")
    expect(PAYMENT_UNCONFIRMED).not.toMatch(/nothing was charged/i)
  })

  test.each([400, 402, 403, 409, 413, 500, 503])("a %i answer shows the sentence and the payment ID, not the server's text", async (status) => {
    answer(status, { error: "some other text. Nothing was charged." })
    expect(await confirmOnlinePayment(signed)).toEqual({ ok: false, error: `${PAYMENT_UNCONFIRMED} Payment ID: pay_Test1` })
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

  test("the server's /verify writes no other error text", () => {
    const fn = readFileSync(join(APP, "..", "supabase", "functions", "dpdp-pay", "index.ts"), "utf8")
    const verify = fn.slice(fn.indexOf("async function verify("), fn.indexOf("async function webhook("))
    const errors = [...verify.matchAll(/error: ([A-Za-z_]+|["`])/g)].map((m) => m[1])
    expect(errors.length).toBeGreaterThan(5)
    expect(errors.filter((e) => e !== "PAYMENT_UNCONFIRMED")).toEqual([])
  })

  test("a failed attempt inside the window shows the sentence, and the panel shows it without extra guide text", () => {
    const frame = readFileSync(join(APP, "src", "lib", "pay-frame.ts"), "utf8")
    expect(frame).toContain("new PayFrameError(PAYMENT_UNCONFIRMED, false, true)")
    expect(frame).not.toContain("The payment failed")
    const panel = readFileSync(join(APP, "src", "components", "BillingPanel.tsx"), "utf8")
    expect(panel).toContain('error.startsWith(PAYMENT_UNCONFIRMED) ? <p role="alert"')
  })

  test("the deploy-order document no longer says the membership table has no row-level security", () => {
    const doc = readFileSync(join(APP, "..", "docs", "invite-approval-deploy-order.md"), "utf8")
    expect(doc).not.toContain("has no row-level security")
    expect(doc).not.toContain("0768 to 0767")
  })
})
