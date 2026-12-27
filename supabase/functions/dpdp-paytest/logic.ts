// Project DPDP, v0.6.1, CHG-DPDP-20261227-001, 27 Dec 2026.
// Purpose: the rules of the owner's temporary ₹1 / US$ 1 payment test. It does not touch dpdp-pay, any price or any firm's billing.
//
// The test runs the chain that already exists, one step at a time, and says PASS or FAIL for each:
//   1 quote (nothing written)  2 start (credit order + payment window)  3 the payment window (in the browser)
//   4 Moneypenny credits the payment  5 the credit is spent on the test item  6 the balance is 0 again
// Steps 4 and 5 are one action inside Moneypenny. The browser only chooses the currency; product, item, amount and
// e-mail are fixed here on the server, so nothing the browser sends can change what is charged.
import { ITEM, PAY_FRAME, PRODUCT, TEST_AMOUNT_MINOR, TEST_CREDITS } from "./fixed.ts"
import { type MnpAnswer, type MnpCall, randomHex } from "./mnp.ts"

export type Currency = "INR" | "USD"
export type Step = { n: number; name: string; pass: boolean; detail: string }

export const STEP_NAMES: Record<number, string> = {
  1: "Price check (quote)",
  2: "Order created",
  3: "Payment window",
  4: "Credit added",
  5: "Credit spent on the test item",
  6: "Balance back to 0",
}

export type Deps = {
  enabled: boolean
  mnp: MnpCall | null
  /** The signed-in person's e-mail if the database says they are the platform owner; otherwise why not. */
  owner: (authHeader: string) => Promise<{ ok: true; email: string } | { ok: false; status: 401 | 403 | 500 }>
  newRunId?: () => string
}

const CODES = ["INR", "USD"]
const REF = new RegExp(`^DPDPT-(${CODES.join("|")})-([0-9a-f]{12})$`)

export function parseOrderRef(v: unknown): { orderRef: string; currency: Currency; runId: string } | null {
  const m = typeof v === "string" ? REF.exec(v) : null
  return m ? { orderRef: m[0], currency: m[1] as Currency, runId: m[2] } : null
}

/** A new address for every run (owner+dpdpt-<run>@domain): each test starts at a balance of 0 and reaches the owner's own mailbox. */
export function testEmail(ownerEmail: string, runId: string): string | null {
  const at = ownerEmail.lastIndexOf("@")
  if (at < 1) return null
  const tag = `+dpdpt-${runId}`
  const local = ownerEmail.slice(0, at).split("+")[0].slice(0, 64 - tag.length)
  return `${local}${tag}${ownerEmail.slice(at)}`.toLowerCase()
}

const step = (n: number, pass: boolean, detail: string): Step => ({ n, name: STEP_NAMES[n], pass, detail })

/** Moneypenny's own refusal code, for the screen. Never a secret or a stack trace. */
function why(a: MnpAnswer | null): string {
  if (!a) return "Moneypenny did not answer."
  const code = a.body?.error?.code
  return `Moneypenny answered ${a.status}${typeof code === "string" ? ` (${code})` : ""}.`
}
const okAnswer = (a: MnpAnswer | null): a is MnpAnswer => !!a && a.status === 200 && a.body?.ok === true
const money = (c: Currency) => (c === "INR" ? "₹1" : "US$ 1")

export function quoteStep(a: MnpAnswer | null, currency: Currency): Step {
  if (!okAnswer(a)) return step(1, false, why(a))
  const b = a.body
  const buy = b.to_buy
  const pass = b.balance === 0 && b.cost_credits === TEST_CREDITS && buy?.credits === TEST_CREDITS && buy?.amount_minor === TEST_AMOUNT_MINOR && buy?.currency === currency
  return step(1, pass, pass ? `Balance 0; ${TEST_CREDITS} credits to buy for ${money(currency)}.` : `Expected balance 0 and ${TEST_CREDITS} credits for ${money(currency)}; got balance ${b.balance}, price ${b.cost_credits} credits, to buy ${buy?.credits ?? "nothing"} for ${buy?.amount_minor ?? "-"} ${buy?.currency ?? ""}.`)
}

/** The payment window is handed to the browser only when the order is exactly 100 minor units in the chosen currency. */
export function startStep(a: MnpAnswer | null, currency: Currency): { step: Step; opts: Record<string, unknown> | null } {
  if (!okAnswer(a)) return { step: step(2, false, why(a)), opts: null }
  const order = a.body.order
  const f = order?.payframe
  const pass = !!f && typeof f.key === "string" && typeof f.order_id === "string" && f.amount === TEST_AMOUNT_MINOR && f.currency === currency && order.amount_minor === TEST_AMOUNT_MINOR && order.currency === currency
  if (!pass) return { step: step(2, false, order ? `Order status ${order.status}: ${order.amount_minor} ${order.currency}, ${f ? "window details do not match" : "no payment window"}.` : "No order was opened."), opts: null }
  return { step: step(2, true, `Razorpay order for ${money(currency)}.`), opts: { key: f.key, order_id: f.order_id, amount: f.amount, currency: f.currency, name: "Veridian DPDP", description: "Payment test" } }
}

export function confirmSteps(a: MnpAnswer | null): Step[] {
  if (!okAnswer(a)) return [step(4, false, why(a)), step(5, false, "Not reached.")]
  const b = a.body
  // A repeated check of an order already paid answers "already" instead of the number of credits: that is one credit, not two.
  const already = b.payment?.already === true && b.order?.status === "paid" && b.order?.credits === TEST_CREDITS
  const credited = b.credited === TEST_CREDITS || already
  const spent = b.paid === true && !!b.hold_id
  return [
    step(4, credited, credited ? `${TEST_CREDITS} credits added${already ? " (already added earlier)" : ""}.` : b.payment?.verified === false ? "The payment side does not show this payment as paid yet." : `Credits added: ${b.credited ?? "none"}.`),
    step(5, spent, spent ? "Spent; the test item is paid." : `Not spent${typeof b.reason === "string" ? ` (${b.reason})` : ""}.`),
  ]
}

export function balanceStep(a: MnpAnswer | null): Step {
  if (!okAnswer(a)) return step(6, false, why(a))
  return step(6, a.body.balance === 0, `Balance ${a.body.balance}.`)
}

/** A step never shows PASS after an earlier one failed: for example, a balance of 0 proves nothing if the credit was never added. */
export function inOrder(list: Step[]): Step[] {
  let failed = 0
  return list.map((s) => {
    if (failed) return s.pass ? { ...s, pass: false, detail: `${s.detail} Not counted: step ${failed} failed.` } : s
    if (!s.pass) failed = s.n
    return s
  })
}

/** Reads the request body but stops as soon as it passes the limit, so a huge request is never held in memory. null = too large. */
export async function readLimited(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null
  const reader = req.body?.getReader()
  if (!reader) return ""
  const text = new TextDecoder()
  let size = 0
  let out = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out + text.decode()
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    out += text.decode(value, { stream: true })
  }
}

export type Answer = { status: number; body: Record<string, unknown> }

/** The one handler for POST /quote, /start and /confirm. Gate order: switch, then settings, then signed-in owner. */
export async function handle(path: string, authHeader: string, body: unknown, deps: Deps): Promise<Answer> {
  if (!deps.enabled) return { status: 503, body: { error: "The payment test is switched off." } }
  if (!deps.mnp) return { status: 503, body: { error: "The payment test is not set up: Moneypenny settings are missing." } }
  if (!authHeader) return { status: 401, body: { error: "Sign in first." } }
  const who = await deps.owner(authHeader)
  if (!who.ok) return { status: who.status, body: { error: who.status === 403 ? "Owner only." : who.status === 401 ? "Sign in first." : "Could not check the sign-in." } }
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
  const mnp: MnpCall = deps.mnp
  const call = (m: "GET" | "POST", p: string, x?: unknown): Promise<MnpAnswer | null> => mnp(m, p, x).catch(() => null)
  const quoteOf = (ref: string, email: string, currency: Currency) =>
    call("GET", `/v1/game_pay/quote?${new URLSearchParams({ order_ref: ref, product: PRODUCT, item: ITEM, email, currency })}`)

  if (path === "quote") {
    const currency = b.currency === "INR" || b.currency === "USD" ? b.currency : null
    if (!currency) return { status: 400, body: { error: "Choose ₹1 or US$ 1." } }
    const orderRef = `DPDPT-${currency}-${(deps.newRunId ?? (() => randomHex(6)))()}`
    const ref = parseOrderRef(orderRef)
    const email = ref ? testEmail(who.email, ref.runId) : null
    if (!email) return { status: 500, body: { error: "Could not check the sign-in." } }
    return { status: 200, body: { order_ref: orderRef, currency, steps: [quoteStep(await quoteOf(orderRef, email, currency), currency)] } }
  }

  const ref = parseOrderRef(b.order_ref)
  const email = ref ? testEmail(who.email, ref.runId) : null
  if (!ref || !email) return { status: 400, body: { error: "That is not a payment test reference." } }

  if (path === "start") {
    // Asked again just before the order is opened: no order unless the price is exactly the test price.
    const before = quoteStep(await quoteOf(ref.orderRef, email, ref.currency), ref.currency)
    if (!before.pass) return { status: 200, body: { steps: [before] } }
    const s = startStep(await call("POST", "/v1/game_pay/start", { order_ref: ref.orderRef, product: PRODUCT, item: ITEM, email, credits: TEST_CREDITS, currency: ref.currency }), ref.currency)
    return { status: 200, body: { steps: [s.step], ...(s.opts ? { hop: PAY_FRAME, opts: { ...s.opts, prefill: { email } } } : {}) } }
  }

  if (path === "confirm") {
    const ids = [b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature]
    if (!ids.every((x) => typeof x === "string" && x.length > 0 && x.length <= 200)) return { status: 400, body: { error: "The payment window's answer is incomplete." } }
    const confirmed = confirmSteps(await call("POST", "/v1/game_pay/confirm", { order_ref: ref.orderRef, razorpay_order_id: ids[0], razorpay_payment_id: ids[1], razorpay_signature: ids[2] }))
    const balance = balanceStep(await quoteOf(ref.orderRef, email, ref.currency))
    return { status: 200, body: { steps: inOrder([...confirmed, balance]) } }
  }

  return { status: 404, body: { error: "No such step." } }
}
