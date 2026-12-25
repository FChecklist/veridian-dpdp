import { useCallback, useEffect, useState, type FormEvent } from "react"
import { RpcFailure } from "@/lib/api"
import type { DpdpClient } from "@/lib/client"

// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-004   Date: 2026-12-25
// Purpose: consent requests (migration 0799). Save the wording, the owner approves it, then make one link per person.
// Links are shown once for the organisation to pass on; nothing is e-mailed from here. Also shows reply contacts of form requests.
const btn = { background: "var(--dpdp-v)", fontSize: 14, padding: "8px 14px" } as const
const ghost = { fontSize: 13.5, padding: "6px 12px", border: "1px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-ink)" } as const
const field = { fontSize: 14, padding: "6px 8px", border: "1px solid var(--dpdp-line)", borderRadius: 8, background: "#fff", color: "var(--dpdp-ink)", width: "100%" } as const

type Campaign = { id: string; audience: string; noticeText: string; purposes: string[]; children: boolean; approvedOn: string | null; issued: number; answered: number }
type State = { isOwner: boolean; campaigns: Campaign[]; contacts: Record<string, string> }

async function call<T>(client: DpdpClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new RpcFailure(error)
  return data as T
}
const read = async (client: DpdpClient, orgId: string): Promise<State> => {
  const [a, contacts] = await Promise.all([
    call<Omit<State, "contacts">>(client, "dpdp_consent_campaigns", { p_org_id: orgId }),
    call<Record<string, string>>(client, "dpdp_icp_reply_contacts", { p_org_id: orgId }),
  ])
  return { ...a, contacts }
}
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean)

export function ConsentRequests({ client, orgId, disabled }: { client: DpdpClient; orgId: string; disabled: boolean }) {
  const [st, setSt] = useState<State | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [links, setLinks] = useState<{ campaign: string; contact: string; url: string }[]>([])
  const [skipped, setSkipped] = useState<string | null>(null)
  const [audience, setAudience] = useState("")
  const [notice, setNotice] = useState("")
  const [purposes, setPurposes] = useState("")
  const [children, setChildren] = useState(false)

  useEffect(() => {
    let cancelled = false
    read(client, orgId).then((s) => { if (!cancelled) setSt(s) }, () => { if (!cancelled) setSt(null) }) // without migration 0799 nothing is shown
    return () => { cancelled = true }
  }, [client, orgId])
  const reload = useCallback(async () => setSt(await read(client, orgId)), [client, orgId])

  async function run(what: () => Promise<void>) {
    setBusy(true); setProblem(null)
    try { await what(); await reload() } catch (e) { setProblem(e instanceof Error ? e.message : "That did not work. Nothing was changed.") } finally { setBusy(false) }
  }
  if (!st) return null
  const off = busy || disabled

  function submit(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      await call(client, "dpdp_consent_campaign_create", { p_org_id: orgId, p: { audience: audience.trim(), noticeText: notice.trim(), purposes: lines(purposes), children } })
      setAudience(""); setNotice(""); setPurposes(""); setChildren(false)
    })
  }

  return (
    <section className="rounded-2xl border p-4" style={{ borderColor: "var(--dpdp-line)", background: "#fff", fontSize: 13.5 }} aria-labelledby="consent-req-h">
      <h4 id="consent-req-h" style={{ fontFamily: "Sora, sans-serif", fontSize: 17, fontWeight: 700, margin: "0 0 4px" }}>Consent requests</h4>
      {problem && <p role="alert" style={{ color: "#8a1c1c" }}>{problem}</p>}
      {Object.keys(st.contacts).length > 0 && <>
        <h5 style={{ fontWeight: 700, margin: "8px 0 4px" }}>Reply contacts from the public form</h5>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>{Object.entries(st.contacts).map(([ref, c]) => <li key={ref}><b>{ref}</b> · {c}</li>)}</ul>
      </>}
      <ul style={{ listStyle: "none", padding: 0, margin: "0 0 10px" }}>
        {st.campaigns.length === 0 && <li style={{ color: "var(--dpdp-ink2)" }}>No consent request yet.</li>}
        {st.campaigns.map((c) => (
          <li key={c.id} style={{ margin: "0 0 10px", paddingBottom: 8, borderBottom: "1px solid var(--dpdp-line)" }}>
            <b>{c.audience}</b>{c.children ? " · for a child, answered by a parent or guardian" : ""} · {c.purposes.join("; ")}
            <div style={{ whiteSpace: "pre-wrap", color: "var(--dpdp-ink2)" }}>{c.noticeText}</div>
            <div>{c.approvedOn ? `Approved by the owner. ${c.answered} of ${c.issued} link(s) answered.` : "Waiting for the owner to approve the wording."}</div>
            {!c.approvedOn && st.isOwner && <button type="button" className="rounded-lg" style={ghost} disabled={off} onClick={() => void run(async () => { await call(client, "dpdp_consent_campaign_approve", { p_org_id: orgId, p_campaign_id: c.id }) })}>Approve this wording</button>}
            {c.approvedOn && <MakeLinks disabled={off} audience={c.audience} make={(people) => void run(async () => {
              const r = await call<{ links: { contact: string; token: string }[]; skipped: number }>(client, "dpdp_consent_links_issue", { p_org_id: orgId, p_campaign_id: c.id, p_contacts: people })
              // New links are added to the list; a link made again replaces only that person's earlier one.
              const made = r.links.map((l) => ({ campaign: c.id, contact: l.contact, url: `${window.location.origin}/p/#${l.token}` }))
              setLinks((old) => [...old.filter((o) => !made.some((m) => m.campaign === o.campaign && m.contact === o.contact)), ...made])
              setSkipped(`${made.length} link(s) made. ${r.skipped} left out because they have already answered.`)
            })} />}
          </li>
        ))}
      </ul>
      {skipped && <p role="status">{skipped}</p>}
      {links.length > 0 && <>
        <p><b>Copy these links now and send each to its own person. They are not kept on this page after you leave it. If one is lost, make it again for that person: the earlier link then stops working.</b></p>
        <textarea style={field} rows={Math.min(8, links.length + 1)} readOnly aria-label="New consent links" value={links.map((l) => `${l.contact}\t${l.url}`).join("\n")} />
      </>}
      <form onSubmit={submit} aria-label="Save a consent request" className="grid gap-2">
        <label>Who is it for?<input style={field} value={audience} maxLength={80} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. Parents of Class 6" /></label>
        <label>The notice they will read<textarea style={field} rows={3} value={notice} maxLength={5000} onChange={(e) => setNotice(e.target.value)} /></label>
        <label>Purposes, one on each line<textarea style={field} rows={3} value={purposes} onChange={(e) => setPurposes(e.target.value)} /></label>
        <label><input type="checkbox" checked={children} onChange={(e) => setChildren(e.target.checked)} /> About a child, answered by a parent or guardian</label>
        <div><button type="submit" className="font-bold text-white rounded-lg" style={btn} disabled={off || audience.trim().length < 2 || notice.trim().length < 20 || lines(purposes).length < 1}>Save for the owner&apos;s approval</button></div>
      </form>
    </section>
  )
}

function MakeLinks({ disabled, audience, make }: { disabled: boolean; audience: string; make: (people: string[]) => void }) {
  const [people, setPeople] = useState("")
  return (
    <div className="grid gap-1">
      <label>People, one e-mail address or phone number on each line<textarea style={field} rows={2} aria-label={`People for ${audience}`} value={people} onChange={(e) => setPeople(e.target.value)} /></label>
      <div><button type="button" className="rounded-lg" style={ghost} disabled={disabled || lines(people).length < 1} onClick={() => { make(lines(people)); setPeople("") }}>Make their links</button></div>
    </div>
  )
}
