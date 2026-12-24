/**
 * Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
 * Purpose: the client's own DPDP policy text. Every save is a new version (drizzle 0776); saving never publishes it.
 * DPDP-083 (CHG-DPDP-20261224-003): Publish and Unpublish call dpdp_publish_page / dpdp_unpublish_page (drizzle 0778). The database
 * decides: while the owner's public-page switch is off, or this organisation is not approved (drizzle 0790), it refuses, and its own words are shown.
 * A policy FILE is never uploaded: only its name and fingerprint are recorded as evidence of kind "policy".
 * Shows nothing when the server refuses (staff) or does not have the functions yet. DRAFT wording, not owner-approved.
 */
import { GRIEVANCE_TIMES } from "../../lib/client-page"
import "./dpdp-onepage-tokens.css"
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
import type { DpdpClient } from "@/lib/client"
import { addEvidence, fetchPageApproval, fetchPolicy, publishPage, savePolicy, unpublishPage, type PolicyState } from "@/lib/api"
import { OfficerForm } from "../OfficerForm"

async function fingerprint(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

export function PolicySection({ client, orgId }: { client: DpdpClient; orgId: string }) {
  const [state, setState] = useState<PolicyState | null>(null)
  const [text, setText] = useState("")
  const [approved, setApproved] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPolicy(client, orgId).then(
      (s) => { if (!cancelled) { setState(s); setText(s.text) } },
      () => { /* not allowed, or an older database: no section */ },
    )
    fetchPageApproval(client, orgId).then(
      (a) => { if (!cancelled) setApproved(a) },
      () => { /* an older database: no line */ },
    )
    return () => { cancelled = true }
  }, [client, orgId])

  if (!state) return null

  async function run(work: () => Promise<string>) {
    setBusy(true)
    setNote(null)
    try {
      setNote(await work())
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      const n = await savePolicy(client, orgId, text)
      setState(await fetchPolicy(client, orgId))
      return `Saved as version ${n}.`
    })
  }
  function publish() {
    void run(async () => {
      const p = await publishPage(client, orgId)
      return `Published policy version ${p.version}. Public page address: https://dpdp.veridian-aios.com/o/${p.slug}`
    })
  }
  function unpublish() {
    void run(async () => {
      await unpublishPage(client, orgId)
      return "The public page is not published."
    })
  }
  function recordFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    void run(async () => {
      await addEvidence(client, orgId, { kind: "policy", title: "DPDP policy file", filename: file.name, sha256: await fingerprint(file), sizeBytes: file.size })
      return "Recorded the policy file's fingerprint."
    })
  }

  return (
    <section aria-label="DPDP policy" className="dpdp-onepage">
      <div className="max-w-[1240px] mx-auto px-5 pb-8" style={{ fontSize: 13.5, color: "var(--dpdp-ink2)" }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: "var(--dpdp-ink)" }}>📄 DPDP policy</h2>
        <p style={{ margin: "4px 0 8px" }}>Draft. This is your organisation&rsquo;s own text. Saving the text or the officer does not publish it or change a published page.</p>
        <form onSubmit={submit}>
          {/* The label sits beside the box, not around it: a wrapped textarea's own text would become part of its name. */}
          <label htmlFor="dpdp-policy-text">Policy text</label>
          <textarea id="dpdp-policy-text" value={text} onChange={(e) => setText(e.target.value)} rows={8} style={{ display: "block", width: "100%", marginTop: 3, padding: 8, borderRadius: 8, border: "1px solid var(--dpdp-line)" }} />
          <button type="submit" disabled={busy} style={{ marginTop: 8, background: "var(--dpdp-v)", color: "#fff", borderRadius: 8, padding: "7px 14px", fontWeight: 600, fontSize: 13 }}>Save policy</button>
        </form>
        <p style={{ margin: "10px 0 0" }}>Publishing shows the organisation&rsquo;s name, last saved policy text, Grievance Officer and this promise on a public page anyone with the address can read: &ldquo;{GRIEVANCE_TIMES}&rdquo;</p>
        {approved === false && <p style={{ margin: "4px 0 0" }}>This public page is not approved yet, so it cannot be published.</p>}
        <div className="flex gap-2.5 flex-wrap" style={{ marginTop: 6 }}>
          <button type="button" disabled={busy} onClick={publish} style={{ background: "var(--dpdp-v)", color: "#fff", borderRadius: 8, padding: "7px 14px", fontWeight: 600, fontSize: 13 }}>Publish public page</button>
          <button type="button" disabled={busy} onClick={unpublish} style={{ background: "transparent", color: "var(--dpdp-ink3)", textDecoration: "underline", padding: "7px 4px", fontSize: 13 }}>Unpublish public page</button>
        </div>
        {note && <p role="status" style={{ margin: "6px 0 0", fontSize: 12.5 }}>{note}</p>}
        {state.versions.length === 0 ? (
          <p>No policy text saved yet.</p>
        ) : (
          <ul aria-label="Saved versions">
            {state.versions.map((v, i) => (
              <li key={v.version}>Version {v.version}, saved {new Date(v.savedOn).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}{i === 0 ? " (current)" : ""}</li>
            ))}
          </ul>
        )}
        <label style={{ display: "block", marginTop: 8 }}>Record the policy file (optional)
          <input type="file" disabled={busy} onChange={recordFile} style={{ display: "block", marginTop: 3 }} />
        </label>
        <p style={{ margin: "4px 0 0", fontSize: 12 }}>The file stays on your device. Only its name, size and fingerprint are recorded.</p>
      </div>
      <OfficerForm client={client} orgId={orgId} />
    </section>
  )
}
