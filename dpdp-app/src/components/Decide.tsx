import "./onepage/dpdp-onepage-tokens.css"
import { useCallback, useEffect, useState } from "react"
import { GuidedError } from "@/components/GuidedError"
import { fetchIcpRegister } from "@/lib/api"
import type { DpdpClient } from "@/lib/client"
import type { IcpItem } from "@/lib/icp"
import { decisionText, fetchDecisions, isHttpsLink, recordDecision, undoDecision, type Decision, type DecisionAction } from "@/lib/records"

// DPDP-062: the Decide screen, for the people who see the whole organisation. It only records; nothing is deleted or moved.
// Closed until asked for, so the line names do not appear twice on the page.
const ghost = { fontSize: 13.5, padding: "6px 12px", border: "1px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-ink)", borderRadius: 8 } as const

export function Decide({ client, orgId }: { client: DpdpClient; orgId: string }) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<IcpItem[]>([])
  const [decisions, setDecisions] = useState<Decision[]>([])
  const [links, setLinks] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [i, d] = await Promise.all([fetchIcpRegister(client, orgId), fetchDecisions(client, orgId)])
      setItems(i); setDecisions(d); setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [client, orgId])
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [open, load])

  const run = async (work: () => Promise<unknown>) => {
    try { await work(); await load() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const record = (id: string, action: DecisionAction) => run(() => recordDecision(client, orgId, id, action, action === "move_to_link" ? (links[id] ?? "").trim() : undefined))

  return (
    <div className="dpdp-onepage">
      <div className="max-w-[1240px] mx-auto px-5 pt-4">
        <button type="button" style={ghost} aria-expanded={open} onClick={() => setOpen(!open)}>Decide: keep a note of what to delete or move</button>
        {open && (
          <section aria-label="Decide" className="rounded-[22px] border p-6 mt-2" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
            <p style={{ fontSize: 13.5, margin: "0 0 10px" }}>This records your decision. Nothing is deleted or moved.</p>
            {items.length === 0 && <p style={{ fontSize: 13.5 }}>No line in your register yet.</p>}
            <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 13.5 }}>
              {items.map((i) => {
                const d = decisions.find((x) => x.itemId === i.id)
                const link = (links[i.id] ?? "").trim()
                return (
                  <li key={i.id} data-decide={i.name} style={{ margin: "0 0 10px" }}>
                    <b>{i.name}</b> · {decisionText(i.disposition, i.dispositionLink)}
                    <div className="flex gap-2 flex-wrap mt-1">
                      <button type="button" style={ghost} onClick={() => void record(i.id, "delete")}>Delete</button>
                      <input style={ghost} aria-label={`Link to move ${i.name} to`} placeholder="https://" value={links[i.id] ?? ""} onChange={(e) => setLinks({ ...links, [i.id]: e.target.value })} />
                      <button type="button" style={ghost} disabled={!isHttpsLink(link)} onClick={() => void record(i.id, "move_to_link")}>Move to link</button>
                      {d?.canUndo && <button type="button" style={ghost} onClick={() => void run(() => undoDecision(client, orgId, d.id))}>Undo</button>}
                    </div>
                  </li>
                )
              })}
            </ul>
            {error && <GuidedError message={error} inline />}
          </section>
        )}
      </div>
    </div>
  )
}
