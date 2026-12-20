// P07 0764 (drizzle/0764): the owner's list of people waiting. A staff row
// (used an invite link) can be approved or turned down; nobody on it can see the
// organisation until Approve. An owner row (invited as a client owner) cannot be
// approved here: the invitee accepts it, or the owner withdraws it. The list is
// shown only to owners and only when someone is waiting. On a database without
// 0764 the list call fails, and the component shows nothing (the rest of the page is unchanged).
import { useEffect, useState } from "react"
import type { DpdpClient } from "@/lib/client"
import { approveMember, declineMember, listPendingMembers, withdrawOwnerInvite } from "@/lib/api"
import type { PendingMember } from "@/lib/rpc-types"

export function JoinRequests({ client, orgId, refetch }: { client: DpdpClient; orgId: string; refetch: () => Promise<void> }) {
  const [rows, setRows] = useState<PendingMember[]>([])
  const [tick, setTick] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Re-read the list each time `tick` changes (after a decision). A failed read
  // (older database, or not an owner) leaves the list empty.
  useEffect(() => {
    let cancelled = false
    listPendingMembers(client, orgId).then(
      (r) => { if (!cancelled) setRows(r) },
      () => { if (!cancelled) setRows([]) },
    )
    return () => { cancelled = true }
  }, [client, orgId, tick])

  // Approve, turn down, or withdraw one row, then re-read the list and the page.
  async function decide(membershipId: string, action: "approve" | "decline" | "withdraw") {
    setBusyId(membershipId)
    setError(null)
    try {
      if (action === "approve") await approveMember(client, orgId, membershipId)
      else if (action === "decline") await declineMember(client, orgId, membershipId)
      else await withdrawOwnerInvite(client, orgId, membershipId)
      setTick((n) => n + 1)
      await refetch()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId(null)
    }
  }

  if (rows.length === 0) return null

  return (
    <section aria-labelledby="join-requests-title" className="px-4 py-3" style={{ borderBottom: "1px solid var(--dpdp-line2)" }}>
      <h2 id="join-requests-title" style={{ fontSize: 18, margin: "0 0 6px", fontWeight: 700 }}>People waiting to join</h2>
      <p style={{ fontSize: 14, color: "var(--dpdp-ink3)", margin: "0 0 10px" }}>
        People who used your invite link see nothing of this organisation until you approve them. Owners you invited see nothing until they accept.
      </p>
      <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {rows.map((r) => (
          <li key={r.membershipId} className="py-2 flex flex-wrap items-center gap-2" style={{ fontSize: 14 }}>
            <b>{r.email}</b>
            {r.level === "owner" ? (
              <>
                <span style={{ color: "var(--dpdp-ink3)" }}>
                  Invited as owner. Waiting for them to accept{r.expiresAt ? ` (until ${new Date(r.expiresAt).toLocaleDateString()})` : ""}.
                </span>
                <button type="button" disabled={busyId !== null} onClick={() => void decide(r.membershipId, "withdraw")}>Withdraw invitation</button>
              </>
            ) : (
              <>
                <button type="button" disabled={busyId !== null} onClick={() => void decide(r.membershipId, "approve")}>Approve</button>
                <button type="button" disabled={busyId !== null} onClick={() => void decide(r.membershipId, "decline")}>Turn down</button>
              </>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" style={{ fontSize: 14, color: "var(--dpdp-ink3)", margin: "8px 0 0" }}>{error}</p>}
    </section>
  )
}
