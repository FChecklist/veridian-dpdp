/**
 * Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
 * Purpose: one small form for the Grievance Officer. One entry fills the officer record and the account profile (drizzle 0777).
 * It shows nothing when the server refuses (staff) or does not have the function yet.
 */
import { useEffect, useState, type FormEvent } from "react"
import type { DpdpClient } from "@/lib/client"
import { fetchOfficer, saveOfficer } from "@/lib/api"
import { AppointmentModeSelect } from "./AppointmentModeSelect"

export function OfficerForm({ client, orgId }: { client: DpdpClient; orgId: string }) {
  const [draft, setDraft] = useState<{ name: string; email: string; designation: string } | null>(null)
  const [mode, setMode] = useState("") // never pre-filled: chosen on every save
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchOfficer(client, orgId).then(
      (o) => { if (!cancelled) setDraft({ name: o.name ?? "", email: o.email ?? "", designation: o.designation ?? "" }) },
      () => { /* not allowed, or an older database: no form */ },
    )
    return () => { cancelled = true }
  }, [client, orgId])

  if (!draft) return null
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!draft) return
    setBusy(true)
    setNote(null)
    try {
      await saveOfficer(client, orgId, { ...draft, appointmentMode: mode })
      setNote("Officer saved.")
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  const input = { display: "block", width: "100%", marginTop: 3, padding: "6px 8px", borderRadius: 8, border: "1px solid var(--dpdp-line)", fontSize: 13 } as const
  const field = (key: "name" | "email" | "designation", label: string, required: boolean) => (
    <label>{label}
      <input style={input} value={draft[key]} required={required} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} autoComplete="off" />
    </label>
  )
  return (
    <form onSubmit={(e) => void submit(e)} aria-label="Grievance Officer" style={{ maxWidth: 1240, margin: "10px auto", padding: "0 20px", fontSize: 13.5 }}>
      <b>Grievance Officer</b>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 }}>
        {field("name", "Officer name", true)}
        {field("email", "Officer e-mail", true)}
        {field("designation", "Officer designation (optional)", false)}
        <AppointmentModeSelect value={mode} onChange={setMode} style={input} required />
      </div>
      <button type="submit" disabled={busy} style={{ marginTop: 8, background: "var(--dpdp-v)", color: "#fff", borderRadius: 8, padding: "7px 14px", fontWeight: 600, fontSize: 13 }}>Save officer</button>
      {note && <p role="status" style={{ margin: "6px 0 0", fontSize: 12.5 }}>{note}</p>}
    </form>
  )
}
