/// <reference types="bun-types" />
// Project: DPDP (P07). Change ID: CHG-DPDP-20261225-003. Date: 2026-12-25.
// Purpose: drive the real payment screens and the real pay frame listener in a test DOM and read what the payer sees.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import type { ReactNode } from "react"
import type { DpdpClient } from "./client"

const HOP = "https://pay.example.test/payframe/"
const UNCONFIRMED = "Your payment could not be confirmed. Please do not pay again."
const LOAD_FAILED = "Could not reach the payment service. Check your internet and try again."
const OPEN_FAILED = "Could not open the payment window. Please try again."
const PAID = { t: "paid", resp: { razorpay_order_id: "order_Test1", razorpay_payment_id: "pay_Test1", razorpay_signature: "sig" } }

let act: typeof import("react").act
let createElement: typeof import("react").createElement
let createRoot: typeof import("react-dom/client").createRoot
let BillingPanel: typeof import("../components/BillingPanel").BillingPanel
let PaymentDue: typeof import("../components/PaymentDue").PaymentDue
let PackNudge: typeof import("../components/PackNudge").PackNudge
let Fragment: typeof import("react").Fragment
let payViaFrame: typeof import("./pay-frame").payViaFrame
let hold: typeof import("./pay-hold")
let realFetch: typeof fetch
let unmount: (() => void) | null = null

beforeAll(async () => {
  GlobalRegistrator.register({ url: "https://app.example.test/", settings: { disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true } })
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  ;({ act, createElement, Fragment } = await import("react"))
  ;({ PackNudge } = await import("../components/PackNudge"))
  ;({ createRoot } = await import("react-dom/client"))
  ;({ BillingPanel } = await import("../components/BillingPanel"))
  ;({ PaymentDue } = await import("../components/PaymentDue"))
  ;({ payViaFrame } = await import("./pay-frame"))
  hold = await import("./pay-hold")
  realFetch = globalThis.fetch
})
afterEach(async () => {
  if (unmount) await act(async () => unmount!())
  unmount = null
  hold.clearHold("org1")
  sessionStorage.clear()
  localStorage.clear()
  document.body.innerHTML = ""
  globalThis.fetch = realFetch
})
afterAll(async () => { await GlobalRegistrator.unregister() })

const client = {
  accessToken: async () => "token",
  rpc: async (name: string) => ({
    error: null,
    data: name === "dpdp_my_billing"
      ? { state: "trial", trialEndsAt: "2026-01-01T00:00:00", interval: null, lastConfirmedAt: null }
      : name === "dpdp_my_account"
      ? { hasAccount: true, orgId: "org1", state: "LOCKED", coveredByFirm: false, money: { monthPaise: 59900, baseMonthlyPaise: 59900, yearPaise: 599000, yearlyMonthsCharged: 10, offerLabel: null, paidUntil: null, pack: { available: false, onPack: false, pricePaise: 0, days: 0, maxClients: 0 }, perClient: { includedClients: 0, extraMonthlyPaise: 0 } } }
      : null,
  }),
} as unknown as DpdpClient

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
const text = () => document.body.textContent ?? ""
const buttons = () => [...document.querySelectorAll("button")].map((b) => b.textContent ?? "")
const payButtons = () => buttons().filter((b) => /^(Pay|Renew)/.test(b))
async function press(label: RegExp) {
  const b = [...document.querySelectorAll("button")].find((x) => label.test(x.textContent ?? ""))
  if (!b) throw new Error(`no button ${label}: ${buttons().join(" | ")}`)
  await act(async () => b.click())
  await tick()
}
async function show(node: ReactNode) {
  const box = document.body.appendChild(document.createElement("div"))
  const root = createRoot(box)
  unmount = () => root.unmount()
  await act(async () => root.render(node))
  await tick()
}
async function fromFrame(data: unknown) {
  const frame = document.querySelector("iframe")!
  await act(async () => { window.dispatchEvent(new MessageEvent("message", { data, origin: new URL(HOP).origin, source: frame.contentWindow })) })
  await tick()
}
/** The server: an order is always opened; /verify gives the status asked for. */
function server(verifyStatus: number) {
  globalThis.fetch = (async (url: string) => String(url).endsWith("/verify")
    ? new Response(JSON.stringify(verifyStatus === 200 ? { ok: true } : { error: "x" }), { status: verifyStatus })
    : new Response(JSON.stringify({ ok: true, hop: HOP, razorpay: { order_id: "order_Test1" }, amountPaise: 599000 }), { status: 200 })) as unknown as typeof fetch
}
async function startPayment() {
  await act(async () => (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
  await press(/^Pay online/)
}
const panel = () => createElement(BillingPanel, { client, orgId: "org1", inline: true })
const due = () => createElement(PaymentDue, { client, email: null, onSignOut: () => {}, onRetry: () => {} })

describe("messages from the pay frame", () => {
  async function ending(data: unknown) {
    const p = payViaFrame(HOP, {}).then(() => null, (e: { message: string; attempted: boolean }) => e)
    await fromFrame(data)
    return (await p)!
  }
  test.each([LOAD_FAILED, OPEN_FAILED])("a window that never opened keeps its own words: %s", async (message) => {
    const e = await ending({ t: "failed", message })
    expect([e.message, e.attempted]).toEqual([message, false])
  })
  test.each(["Your card was declined.", "The payment failed. Nothing was charged.", undefined])("a failed attempt gives the agreed sentence: %s", async (message) => {
    const e = await ending({ t: "failed", message })
    expect(e.message.startsWith(UNCONFIRMED)).toBe(true)
    expect(e.attempted).toBe(true)
  })
})

describe("the billing panel", () => {
  test.each([LOAD_FAILED, OPEN_FAILED])("window never opened: own words, and paying is still offered: %s", async (message) => {
    server(200)
    await show(panel())
    await startPayment()
    await fromFrame({ t: "failed", message })
    expect(text()).toContain(message)
    expect(text()).not.toContain("do not pay again")
    expect(payButtons()).toHaveLength(1)
  })

  test("declined: the sentence, a next step, and no pay button", async () => {
    server(200)
    await show(panel())
    await startPayment()
    await fromFrame({ t: "failed", message: "Your card was declined." })
    expect(text()).toContain(UNCONFIRMED)
    expect(text()).toContain("no money left your account, reload this page to try again with another card or UPI")
    expect(payButtons()).toEqual([])
    expect(text()).not.toContain("Please pay when you can")
    expect(localStorage.length).toBe(0) // a reload offers payment again
  })

  test("paid but not confirmed: no pay button, no declined advice, and still none after the panel is opened again", async () => {
    server(400)
    await show(panel())
    await startPayment()
    await fromFrame(PAID)
    expect(text()).toContain(`Payment ID: pay_Test1`)
    expect(text()).not.toContain("another card")
    expect(text()).toContain("Reloading this page or opening a new tab does not clear this")
    expect(text()).toContain("write to dpdp@veridian-aios.com")
    expect(localStorage.length).toBe(1)
    expect(payButtons()).toEqual([])
    await act(async () => unmount!())
    await show(panel())
    expect(text()).toContain(UNCONFIRMED)
    expect(payButtons()).toEqual([])
  })
})

describe("two panels on one page (the first-visit screen)", () => {
  const trial = { ...client, rpc: async (name: string) => {
    const r = (await client.rpc(name as never)) as { data: Record<string, unknown> & { money?: object }; error: null }
    if (name === "dpdp_my_account") r.data = { ...r.data, state: "TRIAL", accountType: "business", money: { ...r.data.money, pack: { available: true, onPack: false, pricePaise: 9900, days: 90, maxClients: 5 } } }
    return r
  } } as unknown as DpdpClient
  const part = (id: string) => document.getElementById(id)!
  const payIn = (id: string) => [...part(id).querySelectorAll("button")].map((b) => b.textContent ?? "").filter((b) => /^(Pay|Renew|Choose how)/.test(b))
  async function both() {
    await show(createElement(Fragment, null,
      createElement("div", { id: "nudge" }, createElement(PackNudge, { client: trial, orgId: "org1" })),
      createElement("div", { id: "pill" }, createElement(BillingPanel, { client: trial, orgId: "org1" }))))
    await act(async () => part("pill").querySelector("button")!.click()) // the lower-left panel is open BEFORE the payment
    await tick()
  }

  test.each([["paid but not confirmed", PAID], ["declined", { t: "failed", message: "Your card was declined." }]])("%s in one panel stops the other, already open, at once", async (_name, ending) => {
    server(400)
    await both()
    expect(payIn("pill")).toHaveLength(1)
    await press(/^Choose how to pay$/)
    await act(async () => (part("nudge").querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    await act(async () => [...part("nudge").querySelectorAll("button")].find((b) => /^Pay online/.test(b.textContent ?? ""))!.click())
    await tick()
    await fromFrame(ending)
    for (const id of ["nudge", "pill"]) {
      expect(part(id).textContent).toContain(UNCONFIRMED)
      expect(payIn(id)).toEqual([])
    }
    expect(text()).not.toContain("You can pay now or later")
  })

  test("a hold set elsewhere and then cleared is followed by both", async () => {
    await both()
    expect(text()).toContain("You can pay now or later")
    await act(async () => hold.writeHold("org1", { kind: "unconfirmed", message: UNCONFIRMED, baseline: "none" }))
    expect([...payIn("nudge"), ...payIn("pill")]).toEqual([])
    expect(text()).not.toContain("You can pay now or later")
    await act(async () => hold.clearHold("org1"))
    await tick()
    expect(payIn("pill")).toHaveLength(1)
    expect(text()).toContain("You can pay now or later")
  })

  test("older figures in a panel do not release a hold, and it ends after 24 hours", async () => {
    const active = { ...client, rpc: async (name: string) => name === "dpdp_my_billing" ? { error: null, data: { state: "active", interval: "year", lastConfirmedAt: "2025-01-01T00:00:00" } } : client.rpc(name as never) } as unknown as DpdpClient
    hold.writeHold("org1", { kind: "unconfirmed", message: UNCONFIRMED, baseline: "2026-01-01T00:00:00" })
    await show(createElement(BillingPanel, { client: active, orgId: "org1", inline: true }))
    expect(hold.readHold("org1")).not.toBeNull()
    const realNow = Date.now
    Date.now = () => realNow() + 25 * 3_600_000
    try { expect(hold.readHold("org1")).toBeNull() } finally { Date.now = realNow }
  })
})

describe("a held payment that is later booked", () => {
  test("is released, the parent is told once, and nothing asks to pay", async () => {
    let told = 0
    hold.writeHold("org1", { kind: "unconfirmed", message: UNCONFIRMED, baseline: "none" })
    const paid = { ...client, rpc: async (name: string) => name === "dpdp_my_billing" ? { error: null, data: { state: "active", interval: "year", lastConfirmedAt: "2026-12-25T00:00:00" } } : client.rpc(name as never) } as unknown as DpdpClient
    await show(createElement(BillingPanel, { client: paid, orgId: "org1", inline: true, onPaid: () => { told++ } }))
    expect(told).toBe(1)
    expect(hold.readHold("org1")).toBeNull()
    expect(text()).not.toContain(UNCONFIRMED)
  })
})

describe("the Payment due screen", () => {
  test("a held payment leaves no empty Pay box: the message shows before the figures load and cannot be closed away", async () => {
    hold.writeHold("org1", { kind: "unconfirmed", message: UNCONFIRMED, baseline: "none" })
    await show(due())
    expect(text()).toContain(UNCONFIRMED)
    expect(buttons()).not.toContain("Close")
    await act(async () => unmount!())
    const noBilling = { ...client, rpc: async (name: string) => name === "dpdp_my_billing" ? { error: { message: "x" }, data: null } : client.rpc(name as never) } as unknown as DpdpClient
    await show(createElement(PaymentDue, { client: noBilling, email: null, onSignOut: () => {}, onRetry: () => {} }))
    expect(text()).toContain(UNCONFIRMED)
  })

  test("after an unconfirmed payment there is no Pay now button or invitation to pay", async () => {
    server(400)
    await show(due())
    await press(/^Pay now$/)
    await startPayment()
    await fromFrame(PAID)
    expect(text()).toContain(UNCONFIRMED)
    expect(payButtons()).toEqual([])
    expect(text()).not.toContain("Pay online: Razorpay's window opens")
    await act(async () => unmount!())
    await show(due())
    expect(text()).toContain(UNCONFIRMED)
    expect(payButtons()).toEqual([])
  })
})
