// Project DPDP, v0.6.1, CHG-DPDP-20261227-001, 27 Dec 2026.
// Purpose: the screen of the owner's temporary ₹1 / US$ 1 payment test. It shows PASS or FAIL for each of the six steps.
// The server (supabase/functions/dpdp-paytest) decides who may run it and what is charged; this screen only asks, opens the
// same payment window the app already uses, and shows the answers.
import { useState } from "react"
import { payViaFrame, type PaidResponse } from "@/lib/pay-frame"

type Step = { n: number; name: string; pass: boolean; detail: string }
const NAMES = ["Price check (quote)", "Order created", "Payment window", "Credit added", "Credit spent on the test item", "Balance back to 0"]
const URL_BASE = `${(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "")}/functions/v1/dpdp-paytest`

export function PaymentTest({ accessToken }: { accessToken: () => Promise<string | null> }) {
  const [steps, setSteps] = useState<Record<number, Step>>({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")
  // Kept after the window finishes, so a slow confirmation can be asked again without paying again.
  const [paid, setPaid] = useState<(PaidResponse & { order_ref: string }) | null>(null)

  const show = (list: Step[]) => setSteps((s) => ({ ...s, ...Object.fromEntries(list.map((x) => [x.n, x])) }))

  async function ask(path: "quote" | "start" | "confirm", body: unknown): Promise<{ steps?: Step[]; order_ref?: string; hop?: string; opts?: Record<string, unknown> }> {
    const token = await accessToken()
    if (!token) throw new Error("Please sign in first, then come back to this page.")
    const res = await fetch(`${URL_BASE}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || "") },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data) throw new Error(data?.error || `The payment test did not answer (${res.status}).`)
    show(data.steps || [])
    return data
  }

  async function guard(work: () => Promise<void>) {
    setBusy(true)
    setNote("")
    try {
      await work()
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const run = (currency: "INR" | "USD") =>
    guard(async () => {
      setSteps({})
      setPaid(null)
      const q = await ask("quote", { currency })
      if (!q.steps?.[0]?.pass) return
      const s = await ask("start", { order_ref: q.order_ref })
      if (!s.opts || !s.hop) return
      let resp: PaidResponse
      try {
        resp = await payViaFrame(s.hop, s.opts)
      } catch (e) {
        show([{ n: 3, name: NAMES[2], pass: false, detail: e instanceof Error ? e.message : String(e) }])
        return
      }
      show([{ n: 3, name: NAMES[2], pass: true, detail: `Paid. Payment ID ${resp.razorpay_payment_id}.` }])
      const done = { ...resp, order_ref: q.order_ref as string }
      setPaid(done)
      await ask("confirm", done)
    })

  const button = { padding: "10px 16px", borderRadius: 10, border: "1px solid currentColor", fontWeight: 600, cursor: "pointer" } as const
  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "24px 16px" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700 }}>Payment test (owner only)</h1>
      <p>A real payment of ₹1 or US$ 1 through the live payment services. Keep this tab open until the last step shows.</p>
      <p><a href="/app/">Sign in</a> with the owner's e-mail first, then come back here.</p>
      <p style={{ display: "flex", gap: 10, margin: "14px 0" }}>
        <button type="button" style={button} disabled={busy} onClick={() => void run("INR")}>Pay ₹1 (test)</button>
        <button type="button" style={button} disabled={busy} onClick={() => void run("USD")}>Pay US$ 1 (test)</button>
      </p>
      <ol>
        {NAMES.map((name, i) => {
          const s = steps[i + 1]
          return (
            <li key={name} style={{ margin: "8px 0" }}>
              <b>{s ? (s.pass ? "PASS" : "FAIL") : "-"}</b> {i + 1}. {name}
              {s ? <div style={{ fontSize: 13 }}>{s.detail}</div> : null}
            </li>
          )
        })}
      </ol>
      {busy ? <p role="status">Working...</p> : null}
      {note ? <p role="alert">{note}</p> : null}
      {paid && !busy && !(steps[4]?.pass && steps[5]?.pass && steps[6]?.pass) ? (
        <p>
          <button type="button" style={button} onClick={() => void guard(async () => { await ask("confirm", paid) })}>Check the payment again (no new charge)</button>
        </p>
      ) : null}
    </main>
  )
}
