import "./onepage/dpdp-onepage-tokens.css"
import { useEffect, useState } from "react"
import { GuidedError } from "@/components/GuidedError"
import { fetchAllAnswers } from "@/lib/answers"
import { fetchIcpRegister, fetchProveOverview } from "@/lib/api"
import type { DpdpClient } from "@/lib/client"
import { buildDataMap, fetchEmailLog, type DataMapRow, type EmailRecord } from "@/lib/records"

// Plain words for the stored e-mail kinds and states, so no code is shown on screen.
const MAIL_KIND: Record<string, string> = {
  monday_digest: "Monday e-mail", escalation: "Reminder to a senior person", leak_clock: "Breach deadline e-mail", rights_clock: "Request deadline e-mail",
  statutory: "Legal notice e-mail", invoice: "Invoice", owner_invite: "Owner invite", decision: "Decision e-mail", weekly_history: "Weekly history e-mail",
}
const MAIL_STATUS: Record<string, string> = { queued: "Not sent yet", sent: "Sent", dry_run: "Not sent (test only)", failed: "Could not be sent" }

// DPDP-070 and 071: one view of the register, who holds each line, where, what was done and what was decided, and the
// organisation's e-mail records. Read only. Closed until asked for.
const ghost = { fontSize: 13.5, padding: "6px 12px", border: "1px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-ink)", borderRadius: 8 } as const
const cell = { padding: "4px 8px", textAlign: "left", verticalAlign: "top", borderBottom: "1px solid var(--dpdp-line)" } as const

export function DataMap({ client, orgId }: { client: DpdpClient; orgId: string }) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<DataMapRow[]>([])
  const [mail, setMail] = useState<EmailRecord[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    Promise.all([
      fetchIcpRegister(client, orgId), fetchProveOverview(client, orgId),
      // Before 0779 and 0786 are applied these two do not exist: the rest of the map still shows.
      fetchAllAnswers(client, orgId).catch(() => []), fetchEmailLog(client, orgId).catch(() => []),
    ]).then(
      ([items, prove, answers, log]) => { if (!cancelled) { setRows(buildDataMap(items, answers, prove.evidence, prove.erasures)); setMail(log); setError(null) } },
      (e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)) },
    )
    return () => { cancelled = true }
  }, [open, client, orgId])

  return (
    <div className="dpdp-onepage">
      <div className="max-w-[1240px] mx-auto px-5 pt-4">
        <button type="button" style={ghost} aria-expanded={open} onClick={() => setOpen(!open)}>Data map</button>
        {open && (
          <section aria-label="Data map" className="rounded-[22px] border p-6 mt-2" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)", overflowX: "auto" }}>
            <table style={{ fontSize: 13.5, borderCollapse: "collapse", width: "100%" }}>
              <thead><tr>{["What", "Who holds it", "Where", "What was done", "Decision"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr></thead>
              <tbody>{rows.map((r) => <tr key={r.id} data-map={r.what}>{[r.what, r.who, r.where, r.done, r.decision].map((v, n) => <td key={n} style={cell}>{v}</td>)}</tr>)}</tbody>
            </table>
            <p style={{ fontSize: 13.5, margin: "10px 0 0" }}>Latest e-mail records (up to 20 shown): {mail.length}</p>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 13 }}>
              {mail.slice(0, 20).map((m) => <li key={m.id}>{m.createdAt.slice(0, 10)} · {MAIL_KIND[m.kind] ?? "E-mail"} · {MAIL_STATUS[m.status] ?? "Not sent yet"}</li>)}
            </ul>
            {error && <GuidedError message={error} inline />}
          </section>
        )}
      </div>
    </div>
  )
}
