// P07 0764 (drizzle/0764): shown to a signed-in person who has no active
// membership yet. Two cases: they used an invite link and wait for an owner
// (requested), or someone invited them as an owner and they must accept first
// (invites). Neither case gives access until the owner approves or the person
// accepts. No pages or records of the organisation are shown here; an owner
// invitation shows only the organisation's name.
import { useState } from "react"
import type { PendingOwnerInvite } from "@/lib/rpc-types"

export function AwaitingApproval({
  requested, invites, onAccept, onSignOut,
}: {
  requested: boolean
  invites: PendingOwnerInvite[]
  onAccept: (orgId: string) => Promise<void>
  onSignOut: () => void
}) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Accepting gives access; the parent then reloads the page.
  async function accept(orgId: string) {
    setBusyId(orgId)
    setError(null)
    try {
      await onAccept(orgId)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusyId(null)
    }
  }

  return (
    <main className="min-h-screen px-6 py-10" style={{ maxWidth: 560, margin: "0 auto" }}>
      <h1 style={{ fontSize: 24, margin: "0 0 12px", fontWeight: 700 }}>{invites.length > 0 ? "Accept your invitation" : "Waiting for approval"}</h1>
      {invites.map((i) => (
        <section key={i.membershipId} className="mb-6">
          <p style={{ fontSize: 15, margin: "0 0 10px" }}>
            You have been invited as an owner of <b>{i.orgName}</b>. You will see its pages after you accept.
          </p>
          <button type="button" disabled={busyId !== null} onClick={() => void accept(i.orgId)}>Accept the owner invitation</button>
        </section>
      ))}
      {requested && (
        <p style={{ fontSize: 15, margin: "0 0 18px" }}>
          Your request to join is with an owner of the organisation. You will see its pages once it is approved.
        </p>
      )}
      {error && <p role="alert" style={{ fontSize: 14, margin: "0 0 12px" }}>{error}</p>}
      <button type="button" onClick={onSignOut}>Sign out</button>
    </main>
  )
}
