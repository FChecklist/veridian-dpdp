import { useCallback, useEffect, useState } from "react"
import type { DpdpClient } from "@/lib/client"
import { clientExit, clientExitCancel, clientExitExport, fetchExitState, fetchOwnAccountOffers, openOwnAccount, type ExitState, type OwnAccountOffer } from "@/lib/followups"
import { BOX_K2, TERMS_VERSION } from "@/lib/terms"
import { TermsCheckbox } from "./TermsBox"
import { niceDate } from "@/lib/icp-prove"

// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003   Date: 2026-12-25
// Purpose: the owner ends the engagement with the firm, downloads all records, or cancels the deletion (point 37).
// It reads its own state, so it also works on the "payment is due" screen. Nothing shows where no firm has access.
const ghost = { fontSize: 13.5, padding: "6px 12px", border: "1px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-ink)" } as const
const field = { fontSize: 14, padding: "6px 8px", border: "1px solid var(--dpdp-line)", borderRadius: 8, background: "#fff", color: "var(--dpdp-ink)", maxWidth: "100%" } as const

/** `orgId` limits the box to one organisation; without it every organisation the person owns is listed. */
export function EngagementExit({ client, orgId }: { client: DpdpClient; orgId?: string }) {
  const [list, setList] = useState<ExitState[]>([])
  const load = useCallback(() => fetchExitState(client).then((l) => (Array.isArray(l) ? l : [])), [client])
  useEffect(() => {
    let cancelled = false
    load().then((l) => { if (!cancelled) setList(l) }, () => {}) // without migration 0798 nothing is shown
    return () => { cancelled = true }
  }, [load])
  const shown = list.filter((x) => !orgId || x.orgId === orgId)
  return <>
    {shown.map((x) => <One key={x.orgId} client={client} s={x} reload={async () => setList(await load())} />)}
    <OwnAccount client={client} orgId={orgId} />
  </>
}

/** After a cancelled ending the organisation is still billed as before. This is where its owner opens its own account. */
function OwnAccount({ client, orgId }: { client: DpdpClient; orgId?: string }) {
  const [offers, setOffers] = useState<OwnAccountOffer[]>([])
  const [ticked, setTicked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    fetchOwnAccountOffers(client).then((l) => { if (!cancelled) setOffers(l) }, () => {}) // without migration 0801 nothing is shown
    return () => { cancelled = true }
  }, [client])

  async function open(id: string) {
    setBusy(true); setProblem(null)
    try { await openOwnAccount(client, id, TERMS_VERSION, ticked); setDone(true) } catch (e) { setProblem(e instanceof Error ? e.message : "That did not work. Nothing was changed.") } finally { setBusy(false) }
  }

  return <>{offers.filter((o) => !orgId || o.orgId === orgId).map((o) => (
    <div key={o.orgId} style={{ marginTop: 14, fontSize: 13.5 }}>
      <b>Open your own account: {o.name}</b>
      {done ? <p role="status">Your account is open. Reload the page to see it and to pay.</p> : <>
        <p style={{ color: "var(--dpdp-ink2)" }}>This organisation is still billed as it was before. Its own account continues from the same date: there is no new free period.</p>
        {problem && <p role="alert" style={{ color: "#8a1c1c" }}>{problem}</p>}
        <TermsCheckbox box={BOX_K2} checked={ticked} onChange={setTicked} disabled={busy} />
        <button type="button" className="rounded-lg" style={ghost} disabled={busy || !ticked} onClick={() => void open(o.orgId)}>Open the account</button>
      </>}
    </div>
  ))}</>
}

function One({ client, s, reload }: { client: DpdpClient; s: ExitState; reload: () => Promise<void> }) {
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function run(what: () => Promise<string>) {
    setBusy(true); setNote(null); setProblem(null)
    try { setNote(await what()); await reload() } catch (e) { setProblem(e instanceof Error ? e.message : "That did not work. Nothing was changed.") } finally { setBusy(false) }
  }
  const download = () => run(async () => {
    const data = await clientExitExport(client, s.orgId)
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "all-records.json"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return "Your records were downloaded."
  })

  return (
    <details style={{ marginTop: 14, fontSize: 13.5 }} open={s.pendingUntil !== null}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>End the engagement with the firm: {s.name}</summary>
      {problem && <p role="alert" style={{ color: "#8a1c1c" }}>{problem}</p>}
      {note && <p role="status">{note}</p>}
      {s.pendingUntil ? <>
        <p>The engagement has ended. Download your records by {niceDate(s.pendingUntil)}. After that date the data may be deleted. {s.canCancel ? "You can cancel the deletion until it happens." : "This ending was started for you by the service. Write to us if it should be stopped."}</p>
        <div className="flex gap-2 flex-wrap">
          <button type="button" className="rounded-lg" style={ghost} disabled={busy} onClick={() => void download()}>Download all records</button>
          {s.canCancel && <button type="button" className="rounded-lg" style={ghost} disabled={busy} onClick={() => void run(async () => { await clientExitCancel(client, s.orgId); return "The deletion is cancelled. The firm's access stays removed." })}>Cancel the deletion</button>}
        </div>
      </> : <>
        <p style={{ color: "var(--dpdp-ink2)" }}>Access ends at once for the person from the firm who set this up, those named as CA partner or manager, and members of the firm&apos;s account. Check your people list for anyone else. You then have 30 days to download all records, after which the working data may be deleted. History, consent, payment and audit records are kept.</p>
        <div className="flex gap-2 flex-wrap">
          <label>Type your organisation&apos;s name to confirm <input style={field} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button type="button" className="rounded-lg" style={{ ...ghost, color: "#8a1c1c", fontWeight: 700 }} disabled={busy || name.trim() === ""}
            onClick={() => void run(async () => { const r = await clientExit(client, s.orgId, name.trim()); setName(""); return `The firm's access has ended. Download your records by ${niceDate(r.exportUntil)}.` })}>End the engagement</button>
        </div>
      </>}
    </details>
  )
}
