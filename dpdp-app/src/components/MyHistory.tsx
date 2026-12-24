import "./onepage/dpdp-onepage-tokens.css"
import { useEffect, useState } from "react"
import { GuidedError } from "@/components/GuidedError"
import type { DpdpClient } from "@/lib/client"
import { fetchMyHistory, type OwnHistoryRow } from "@/lib/records"

// DPDP-065 and 066: the signed-in person's own History rows, read only. The weekly e-mail links here (#my-history).
export function MyHistory({ client, orgId }: { client: DpdpClient; orgId: string }) {
  const [open, setOpen] = useState(() => window.location.hash === "#my-history")
  const [rows, setRows] = useState<OwnHistoryRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetchMyHistory(client, orgId).then(
      (x) => { if (!cancelled) { setRows(x); setError(null) } },
      (e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)) },
    )
    return () => { cancelled = true }
  }, [open, client, orgId])

  return (
    <div className="dpdp-onepage" id="my-history">
      <div className="max-w-[1240px] mx-auto px-5 pt-4 pb-4">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ fontSize: 13.5, padding: "6px 12px", border: "1px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-ink)", borderRadius: 8 }}>Your history</button>
        {open && (
          <section aria-label="Your history" className="rounded-[22px] border p-6 mt-2" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
            {rows?.length === 0 && <p style={{ fontSize: 13.5, margin: 0 }}>Nothing recorded yet.</p>}
            <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 13.5 }}>
              {(rows ?? []).map((r) => <li key={r.id}>{String(r.occurredAt).slice(0, 10)} · {r.summary}</li>)}
            </ul>
            {error && <GuidedError message={error} inline />}
          </section>
        )}
      </div>
    </div>
  )
}
