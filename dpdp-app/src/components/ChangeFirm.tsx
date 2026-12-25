import { useCallback, useEffect, useState } from "react"
import { RpcFailure } from "@/lib/api"
import type { DpdpClient } from "@/lib/client"

// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-008   Date: 2026-12-25
// Purpose: a client moves to another firm (migration 0803). The client's owner asks; the new firm's owner accepts.
// Both boxes show nothing where they do not apply, or on a database without the migration.
const ghost = { fontSize: 13.5, padding: "6px 12px", border: "1px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-ink)", borderRadius: 8 } as const
const box = { maxWidth: 900, margin: "12px auto", padding: "0 20px", fontSize: 13.5 } as const

async function call<T>(client: DpdpClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new RpcFailure(error)
  return data as T
}
const words = (e: unknown) => (e instanceof Error ? e.message : "That did not work. Nothing was changed.")

export function ChangeFirm({ client, orgId }: { client: DpdpClient; orgId: string }) {
  const [st, setSt] = useState<{ isClient: boolean; pendingTo: string | null } | null>(null)
  const [email, setEmail] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const read = useCallback(() => call<{ isClient: boolean; pendingTo: string | null } | null>(client, "dpdp_firm_change_mine", { p_org_id: orgId }), [client, orgId])
  useEffect(() => {
    let cancelled = false
    read().then((s) => { if (!cancelled) setSt(s) }, () => {})
    return () => { cancelled = true }
  }, [read])
  if (!st?.isClient) return null
  async function run(what: () => Promise<unknown>) {
    setProblem(null)
    try { await what(); setSt(await read()) } catch (e) { setProblem(words(e)) }
  }
  return (
    <details style={box}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>Change your CA / CS / auditor / lawyer firm</summary>
      {problem && <p role="alert" style={{ color: "#8a1c1c" }}>{problem}</p>}
      {st.pendingTo ? <>
        <p>Waiting for {st.pendingTo} to accept. Your present firm keeps access until then.</p>
        <button type="button" style={ghost} onClick={() => void run(() => call(client, "dpdp_firm_change_cancel", { p_org_id: orgId }))}>Withdraw the request</button>
      </> : <>
        <p>Your records stay. When the new firm accepts, your present firm no longer has access.</p>
        <label>E-mail address of the new firm&apos;s owner <input style={{ ...ghost, maxWidth: "100%" }} value={email} onChange={(e) => setEmail(e.target.value)} /></label>{" "}
        <button type="button" style={ghost} disabled={!email.includes("@")} onClick={() => void run(() => call(client, "dpdp_firm_change_request", { p_org_id: orgId, p_firm_owner_email: email.trim() }))}>Ask to move</button>
      </>}
    </details>
  )
}

export function FirmChangeOffers({ client, onAccepted }: { client: DpdpClient; onAccepted: () => Promise<void> }) {
  const [list, setList] = useState<{ id: string; clientName: string }[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    call<{ id: string; clientName: string }[] | null>(client, "dpdp_firm_change_offers", {}).then((l) => { if (!cancelled && Array.isArray(l)) setList(l) }, () => {})
    return () => { cancelled = true }
  }, [client])
  if (list.length === 0) return null
  return (
    <section style={box} aria-label="Clients asking to move to your firm">
      {problem && <p role="alert" style={{ color: "#8a1c1c" }}>{problem}</p>}
      {list.map((o) => (
        <p key={o.id}><b>{o.clientName}</b> asks to move to your firm.{" "}
          <button type="button" style={ghost} onClick={() => void call(client, "dpdp_firm_change_accept", { p_id: o.id }).then(async () => { setList((l) => l.filter((x) => x.id !== o.id)); await onAccepted() }, (e) => setProblem(words(e)))}>Accept</button></p>
      ))}
    </section>
  )
}
