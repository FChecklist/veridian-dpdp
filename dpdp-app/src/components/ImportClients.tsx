// Project DPDP, DP-19: add many clients from a sheet. Every row is shown first; nothing is added until the button is pressed, and nothing is sent.
import { useEffect, useState } from "react"
import type { MyAccountPayload } from "@/lib/rpc-types"
import { billedNote, parseClientSheet, type FirmClients, type ImportRow } from "@/lib/client-import"
import type { AddResult, NewClient } from "./CaClients"

const link = { background: "transparent", color: "var(--dpdp-v)", fontSize: 13.5, textDecoration: "underline", padding: "8px 4px" } as const

export function ImportClients({ existing, loadAccount, onCreate, refetch }: { existing: string[]; loadAccount?: () => Promise<MyAccountPayload>; onCreate: (c: NewClient) => Promise<AddResult>; refetch: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [product, setProduct] = useState<"firm" | "institution">("firm")
  const [busy, setBusy] = useState(false)
  // Kept apart from the pasted text: after adding, the added names are "already in your list".
  const [result, setResult] = useState<{ added: number; failed: string[] } | null>(null)
  // The firm's plan decides which limit applies; read when the panel opens, and again after adding.
  const [firm, setFirm] = useState<FirmClients | null>(null)
  useEffect(() => {
    if (!open || busy) return
    let cancelled = false
    loadAccount?.().then(
      (a) => { if (!cancelled) setFirm(a.hasAccount && a.accountType === "firm" ? { used: a.clients.used, cap: a.clients.cap } : null) },
      () => { /* not readable: the note states both rules */ },
    )
    return () => { cancelled = true }
  }, [open, busy, loadAccount])
  const rows: ImportRow[] = parseClientSheet(text, existing)
  const good = rows.filter((r) => !r.problem)

  async function add() {
    setBusy(true)
    setResult(null)
    let added = 0
    const failed: string[] = []
    // One at a time, so a refusal stops only its own row.
    for (const r of good) {
      try {
        const out = await onCreate({ name: r.name, product, ownerEmail: r.ownerEmail, ownerName: r.ownerName })
        added++
        if (out) failed.push(`${r.name}: added, but the owner’s name was not saved`)
      } catch (e) {
        failed.push(`${r.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    try { await refetch() } catch { /* the list is read again on the next visit */ }
    setResult({ added, failed })
    setText("")
    setBusy(false)
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} style={{ ...link, marginLeft: 8 }}>Add many from a sheet</button>
  return (
    <section aria-label="Add many clients" className="rounded-2xl border p-5 mt-3 text-left" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
      <p style={{ fontSize: 13.5, color: "var(--dpdp-ink2)", margin: "0 0 8px" }}>Copy the rows from your sheet and paste them here: client name, owner’s email, owner’s name (optional). Or choose a CSV file.</p>
      <p style={{ fontSize: 13, color: "var(--dpdp-ink)", margin: "0 0 8px" }}>{billedNote(firm, good.length)}</p>
      <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" aria-label="Choose a CSV file" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { setResult(null); setText(t) }) }} style={{ fontSize: 13, marginBottom: 8 }} />
      <textarea aria-label="Rows from your sheet" rows={5} value={text} onChange={(e) => { setResult(null); setText(e.target.value) }} readOnly={busy} placeholder="Mehta Traders, owner@client.example, Asha Mehta" className="w-full" style={{ padding: "10px 12px", border: "1px solid var(--dpdp-line)", borderRadius: 12, fontSize: 14, background: "#fff" }} />
      <fieldset style={{ border: 0, padding: 0, margin: "8px 0", fontSize: 14 }}>
        <legend style={{ fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)" }}>These are</legend>
        <label className="inline-flex gap-1.5 items-center mr-4"><input type="radio" name="import-product" checked={product === "firm"} onChange={() => setProduct("firm")} disabled={busy} /> Companies, NGOs or firms</label>
        <label className="inline-flex gap-1.5 items-center"><input type="radio" name="import-product" checked={product === "institution"} onChange={() => setProduct("institution")} disabled={busy} /> Schools</label>
      </fieldset>
      {rows.length > 0 && (
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 8px", fontSize: 13 }}>
          {rows.map((r) => (
            <li key={r.line} style={{ color: r.problem ? "var(--dpdp-r)" : "var(--dpdp-ink)", overflowWrap: "anywhere" }}>
              {r.problem ? `Line ${r.line}: ${r.problem}` : `${r.name}: ${r.ownerEmail}`}
            </li>
          ))}
        </ul>
      )}
      {result && <p role="status" style={{ fontSize: 13.5, color: "var(--dpdp-ink)" }}>{result.added} added. Now send each one the message from their row.</p>}
      {result?.failed.map((f) => <p key={f} role="alert" style={{ fontSize: 13, color: "var(--dpdp-r)", margin: "2px 0" }}>{f}</p>)}
      <div className="flex gap-2.5 items-center flex-wrap">
        <button type="button" disabled={busy || good.length === 0} onClick={() => void add()} className="font-bold text-white" style={{ background: "var(--dpdp-v)", fontSize: 14, padding: "10px 16px", borderRadius: 12, opacity: busy || good.length === 0 ? 0.6 : 1 }}>
          {busy ? "Adding…" : good.length === 1 ? "Add 1 client" : `Add ${good.length} clients`}
        </button>
        <button type="button" disabled={busy} onClick={() => { setOpen(false); setText(""); setResult(null) }} style={link}>Close</button>
      </div>
    </section>
  )
}
