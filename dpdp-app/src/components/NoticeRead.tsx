import { useEffect, useState } from "react"
import type { DpdpClient } from "@/lib/client"

// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-004   Date: 2026-12-25
// Purpose: point 28. When the organisation has a privacy notice this person has not marked as read, show it with one button.
type State = { version: string | null; text?: string; readOn?: string | null }

export function NoticeRead({ client, orgId }: { client: DpdpClient; orgId: string }) {
  const [st, setSt] = useState<State | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    client.rpc("dpdp_notice_state", { p_org_id: orgId }).then(
      ({ data, error }) => { if (!cancelled && !error) setSt(data as State) },
      () => {},
    )
    return () => { cancelled = true }
  }, [client, orgId])
  if (!st?.version || st.readOn) return null

  async function read() {
    const { error } = await client.rpc("dpdp_notice_read", { p_org_id: orgId, p_version: st?.version })
    if (error) setProblem(error.message)
    else setSt((s) => (s ? { ...s, readOn: "now" } : s))
  }
  return (
    <section aria-labelledby="notice-read-h" className="rounded-2xl border p-4 mx-auto mb-3 max-w-[900px]" style={{ borderColor: "var(--dpdp-line)", background: "#fff", fontSize: 14 }}>
      <h2 id="notice-read-h" style={{ fontWeight: 700, margin: "0 0 6px" }}>Privacy notice, version {st.version}</h2>
      <details><summary style={{ cursor: "pointer" }}>Read the notice</summary><div style={{ whiteSpace: "pre-wrap" }}>{st.text}</div></details>
      {problem && <p role="alert" style={{ color: "#8a1c1c" }}>{problem}</p>}
      <button type="button" onClick={() => void read()} className="font-bold text-white rounded-lg" style={{ background: "var(--dpdp-v)", fontSize: 14, padding: "8px 14px", marginTop: 8 }}>I have read it</button>
    </section>
  )
}
