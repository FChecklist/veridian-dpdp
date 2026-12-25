import { useEffect, useState } from "react"
import type { DpdpClient } from "@/lib/client"
import {
  ZONE_LABEL, clientExit, clientExitExport, fetchFollowups, fetchReviews, recordFirstReply, recordTold, saveBreachNotice, saveItemExtra, saveRenewal, signReview,
  type Followups, type NoticeInput, type Reviews,
} from "@/lib/followups"
import { niceDate, shortHash, type ProveOverview } from "@/lib/icp-prove"

// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003   Date: 2026-12-25
// Purpose: the follow-up facts on the records above (first replies, telling recipients, where data is kept, the notice to people,
// renewals, the firm's internal review and the owner's exit). The database checks every rule; this only asks and shows.
const btn = { background: "var(--dpdp-v)", fontSize: 14, padding: "8px 14px" } as const
const ghost = { fontSize: 13.5, padding: "6px 12px", border: "1px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-ink)" } as const
const field = { fontSize: 14, padding: "6px 8px", border: "1px solid var(--dpdp-line)", borderRadius: 8, background: "#fff", color: "var(--dpdp-ink)", maxWidth: "100%" } as const
const h4 = { fontFamily: "Sora, sans-serif", fontSize: 15, fontWeight: 700, margin: "12px 0 4px", color: "var(--dpdp-ink)" } as const
const late = { color: "#8a1c1c", fontWeight: 700 } as const

type Run = (what: () => Promise<string | void>) => Promise<void>

export function ProveFollowups({ client, orgId, ov, disabled, run }: { client: DpdpClient; orgId: string; ov: ProveOverview; disabled: boolean; run: Run }) {
  const [f, setF] = useState<Followups | null>(null)
  const [reviews, setReviews] = useState<Reviews | null>(null)
  // Re-read whenever the overview above changes, which it does after every save.
  useEffect(() => {
    let cancelled = false
    Promise.all([fetchFollowups(client, orgId), fetchReviews(client, orgId)]).then(
      ([a, b]) => { if (!cancelled) { setF(a); setReviews(b) } },
      () => { if (!cancelled) { setF(null); setReviews(null) } }, // a database without migration 0798 shows nothing extra
    )
    return () => { cancelled = true }
  }, [client, orgId, ov])
  if (!f || !reviews) return null

  const waiting = f.requests.filter((r) => !r.firstReplyOn && ov.requests.some((q) => q.ref === r.ref && q.state === "open"))
  const toTell = f.erasures.filter((e) => e.needsTold && !e.toldOn && ov.erasures.some((x) => x.id === e.id && x.state === "open"))
  const openBreaches = ov.breaches.filter((b) => b.state !== "closed")
  const current = ov.evidence.filter((e) => !e.withdrawn)

  return (
    <section className="rounded-2xl border p-4" style={{ borderColor: "var(--dpdp-line)", background: "#fff", fontSize: 13.5 }} aria-labelledby="icp-follow-h" data-testid="icp-follow">
      <h4 id="icp-follow-h" style={{ ...h4, fontSize: 17, marginTop: 0 }}>Follow-ups</h4>

      {waiting.length > 0 && <>
        <h5 style={h4}>First reply</h5>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>{waiting.map((r) => (
          <li key={r.ref} style={{ margin: "0 0 6px" }}><b>{r.ref}</b>{r.firstReplyLate && <span style={late}> · no first reply after 14 days</span>}{" "}
            <button type="button" className="rounded-lg" style={ghost} disabled={disabled} onClick={() => void run(async () => { await recordFirstReply(client, orgId, r.ref); return "Recorded the first reply." })}>A first reply was sent</button></li>
        ))}</ul>
      </>}

      {toTell.length > 0 && <>
        <h5 style={h4}>Tell the recipients before marking a deletion done</h5>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>{toTell.map((e) => (
          <li key={e.id} style={{ margin: "0 0 6px" }}><b>{ov.erasures.find((x) => x.id === e.id)?.scope}</b> · goes to {e.recipients}{" "}
            <label>Date they were told or confirmed <input type="date" style={field} disabled={disabled} onChange={(ev) => { const on = ev.target.value; if (on) void run(async () => { await recordTold(client, orgId, e.id, on); return "Recorded." }) }} /></label></li>
        ))}</ul>
      </>}

      {f.items.length > 0 && <>
        <h5 style={h4}>Where each line is kept, and for how long</h5>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {f.items.map((i) => <ItemRow key={i.id} i={i} disabled={disabled} save={(p) => void run(async () => { await saveItemExtra(client, orgId, i.id, p); return "Saved." })} />)}
        </ul>
      </>}

      {openBreaches.map((b) => (
        <NoticeForm key={b.id} title={`Notice to the people affected: breach of ${niceDate(b.becameAwareAt)}`} n={f.breaches.find((x) => x.id === b.id)} disabled={disabled}
          save={(p) => void run(async () => { await saveBreachNotice(client, orgId, b.id, p); return "Notice saved." })} />
      ))}

      {current.length > 0 && <>
        <h5 style={h4}>Renewals of records</h5>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {current.map((e) => {
            const r = f.renewals.find((x) => x.evidenceId === e.id)
            return (
              <li key={e.id} style={{ margin: "0 0 6px" }}><b>{e.title}</b>{r?.due && <span style={late}> · due for renewal</span>}
                <div className="flex gap-2 flex-wrap">
                  <select style={field} aria-label={`Safeguard job for ${e.title}`} disabled={disabled} value={r?.obligationId ?? ""} onChange={(ev) => void run(async () => { await saveRenewal(client, orgId, e.id, ev.target.value || null, r?.renewOn ?? null); return "Saved." })}>
                    <option value="">Which job does it prove?</option>{f.jobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
                  </select>
                  <label>Renew on <input type="date" style={field} disabled={disabled} value={r?.renewOn ?? ""} onChange={(ev) => void run(async () => { await saveRenewal(client, orgId, e.id, r?.obligationId ?? null, ev.target.value || null); return "Saved." })} /></label>
                </div></li>
            )
          })}
        </ul>
      </>}

      <h5 style={h4}>Internal review by the firm</h5>
      <p style={{ margin: "0 0 6px", color: "var(--dpdp-ink2)" }}>A review keeps a copy of the evidence pack as it was on the day. It is an internal review, not a certification.</p>
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {reviews.reviews.length === 0 && <li style={{ color: "var(--dpdp-ink2)" }}>No review signed off yet.</li>}
        {reviews.reviews.map((r) => <li key={r.id}>{niceDate(r.periodFrom)} to {niceDate(r.periodTo)} · {r.reviewerName} · signed {niceDate(r.signedOn)} · <code>{shortHash(r.sha256)}</code>{r.remarks ? ` · ${r.remarks}` : ""}</li>)}
      </ul>
      {reviews.canSign && <ReviewForm disabled={disabled} sign={(p) => void run(async () => { await signReview(client, orgId, p); return "Internal review signed off." })} />}

      {f.isOwner && <ExitBox disabled={disabled}
        end={(name) => void run(async () => { const r = await clientExit(client, orgId, name); return `The firm's access has ended. Download your records by ${niceDate(r.exportUntil)}.` })}
        download={() => void run(async () => {
          const data = await clientExitExport(client, orgId)
          const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }))
          const a = document.createElement("a")
          a.href = url
          a.download = "all-records.json"
          a.click()
          setTimeout(() => URL.revokeObjectURL(url), 60_000)
          return "Your records were downloaded."
        })} />}
    </section>
  )
}

function ItemRow({ i, disabled, save }: { i: Followups["items"][number]; disabled: boolean; save: (p: { locationZone?: string; retentionStart?: string; childExemptionReason?: string }) => void }) {
  const [reason, setReason] = useState(i.childExemptionReason ?? "")
  return (
    <li style={{ margin: "0 0 8px" }}><b>{i.name}</b>
      <div className="flex gap-2 flex-wrap">
        <select style={field} aria-label={`Where ${i.name} is kept`} disabled={disabled} value={i.locationZone ?? ""} onChange={(e) => save({ locationZone: e.target.value })}>
          <option value="">In India or outside?</option>{Object.entries(ZONE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {i.retentionDays !== null && <label>Keeping period starts <input type="date" style={field} disabled={disabled} value={i.retentionStart ?? ""} onChange={(e) => save({ retentionStart: e.target.value })} /></label>}
        {i.children && <span className="flex gap-2 flex-wrap">
          <input style={field} aria-label={`Exemption reason for ${i.name}`} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Exemption reason, if one applies" />
          <button type="button" className="rounded-lg" style={ghost} disabled={disabled || (reason.trim() !== "" && reason.trim().length < 3)} onClick={() => save({ childExemptionReason: reason.trim() })}>Save the reason</button>
        </span>}
      </div>
      {i.children && !i.childExemptionReason && <div style={late}>Children&apos;s data: a parent or guardian answer is needed, or record the exemption.</div>}
    </li>
  )
}

const PARTS = [["consequences", "What it may lead to"], ["steps", "What has been done about it"], ["personCanDo", "What the person can do"], ["contact", "Whom to contact"]] as const

function NoticeForm({ title, n, disabled, save }: { title: string; n: Followups["breaches"][number] | undefined; disabled: boolean; save: (p: NoticeInput) => void }) {
  const [v, setV] = useState({ consequences: n?.consequences ?? "", steps: n?.steps ?? "", personCanDo: n?.personCanDo ?? "", contact: n?.contact ?? "" })
  const [on, setOn] = useState(n?.sentOn ?? "")
  const [count, setCount] = useState(n?.sentCount?.toString() ?? "")
  const full = PARTS.every(([k]) => v[k].trim() !== "")
  function print() {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const html = `<!doctype html><meta charset="utf-8"><title>Notice</title><body style="font:15px/1.5 system-ui;max-width:700px;margin:24px auto">${PARTS.map(([k, label]) => `<h2>${label}</h2><p style="white-space:pre-wrap">${esc(v[k])}</p>`).join("")}`
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }))
    window.open(url, "_blank", "noopener")
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  return (
    <form aria-label={title} onSubmit={(e) => { e.preventDefault(); save({ ...v, ...(on && count !== "" ? { sentOn: on, sentCount: Number(count) } : {}) }) }} className="grid gap-2">
      <h5 style={h4}>{title}</h5>
      {PARTS.map(([k, label]) => <label key={k}>{label}<br /><textarea style={{ ...field, width: "100%" }} rows={2} maxLength={1000} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>)}
      <label>Date it was sent <input type="date" style={field} value={on} disabled={!full} onChange={(e) => setOn(e.target.value)} /></label>
      <label>Number of people it was sent to <input type="number" min={0} style={field} value={count} disabled={!full} onChange={(e) => setCount(e.target.value)} /></label>
      <div className="flex gap-2 flex-wrap">
        <button type="submit" className="font-bold text-white rounded-lg" style={btn} disabled={disabled}>Save the notice</button>
        <button type="button" className="rounded-lg" style={ghost} disabled={!full} onClick={print}>Open to print</button>
      </div>
    </form>
  )
}

function ReviewForm({ disabled, sign }: { disabled: boolean; sign: (p: { periodFrom: string; periodTo: string; reviewerName: string; remarks?: string }) => void }) {
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [name, setName] = useState("")
  const [remarks, setRemarks] = useState("")
  return (
    <form aria-label="Sign off an internal review" className="grid gap-2" onSubmit={(e) => { e.preventDefault(); sign({ periodFrom: from, periodTo: to, reviewerName: name.trim(), ...(remarks.trim() ? { remarks: remarks.trim() } : {}) }) }}>
      <label>Period from <input type="date" style={field} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label>Period to <input type="date" style={field} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <label>Reviewer&apos;s name <input style={field} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Remarks (optional)<br /><textarea style={{ ...field, width: "100%" }} rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
      <div><button type="submit" className="font-bold text-white rounded-lg" style={btn} disabled={disabled || !from || !to || name.trim().length < 2}>Sign off the internal review</button></div>
    </form>
  )
}

function ExitBox({ disabled, end, download }: { disabled: boolean; end: (name: string) => void; download: () => void }) {
  const [name, setName] = useState("")
  return (
    <details style={{ marginTop: 14 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>End the engagement with the firm</summary>
      <p style={{ color: "var(--dpdp-ink2)" }}>The firm&apos;s access ends at once. You then have 30 days to download your records, after which the data may be deleted. The History record is kept. This cannot be undone here.</p>
      <div className="flex gap-2 flex-wrap">
        <label>Type your organisation&apos;s name to confirm <input style={field} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <button type="button" className="rounded-lg" style={{ ...ghost, ...late }} disabled={disabled || name.trim() === ""} onClick={() => end(name.trim())}>End the engagement</button>
        <button type="button" className="rounded-lg" style={ghost} disabled={disabled} onClick={download}>Download all records</button>
      </div>
    </details>
  )
}
