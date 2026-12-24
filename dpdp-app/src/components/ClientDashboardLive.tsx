import { useEffect, useState } from "react"
import { ClientDashboard } from "@/components/ClientDashboard"
import { fetchAllAnswers, heldNames } from "@/lib/answers"
import type { DpdpClient } from "@/lib/client"
import type { ObligationRow } from "@/lib/dpdp-onepage/view-model"

// The client dashboard with the register answers read in. Without them (no right to read all, or 0779 not applied) it
// shows the list exactly as before.
export function ClientDashboardLive({ client, orgId, rows }: { client: DpdpClient; orgId: string; rows: ObligationRow[] }) {
  const [held, setHeld] = useState<{ orgId: string; names: string[] }>({ orgId, names: [] })
  useEffect(() => {
    let cancelled = false
    fetchAllAnswers(client, orgId).then(
      (a) => { if (!cancelled) setHeld({ orgId, names: Array.isArray(a) ? heldNames(a) : [] }) },
      () => { if (!cancelled) setHeld({ orgId, names: [] }) },
    )
    return () => { cancelled = true }
  }, [client, orgId, rows])
  return <ClientDashboard rows={rows} held={held.orgId === orgId ? held.names : []} />
}
