// Offline mock of db/pending-migrations 0782 to 0786 (mock-client.ts). Records only, like the database.
import type { IcpItem } from "./icp"
import { isHttpsLink, type Decision, type EmailRecord } from "./records"

export type RecordsMockState = { decisions: Array<Decision & { undone: boolean }>; mail: EmailRecord[] }
type Result = { data: unknown; error: null } | { data: null; error: { message: string; code?: string } }
const ok = (data: unknown): Result => ({ data, error: null })
const fail = (message: string, code: string): Result => ({ data: null, error: { message, code } })
export const emptyRecords = (): RecordsMockState => ({ decisions: [], mail: [] })

const live = (st: RecordsMockState, itemId: string) => [...st.decisions].reverse().find((d) => d.itemId === itemId && !d.undone)

export function recordsRpc(st: RecordsMockState, items: IcpItem[], log: (kind: string, summary: string) => void, fn: string,
  args: Record<string, unknown> | undefined, canWrite: boolean, now = new Date()): Result {
  if (!canWrite) return fail("Only the people who see the whole organisation can change this", "42501")
  const fresh = (d: Decision) => now.getTime() - Date.parse(d.decidedAt) < 86_400_000
  const show = (item: IcpItem) => { const d = live(st, item.id); item.disposition = d?.action ?? null; item.dispositionLink = d?.link ?? null }
  switch (fn) {
    case "dpdp_decisions":
      return ok(items.filter((i) => i.status === "active").flatMap((i) => { const d = live(st, i.id); return d ? [{ ...d, canUndo: fresh(d) }] : [] }))
    case "dpdp_email_log": return ok(st.mail)
    case "dpdp_decision_record": {
      const action = args?.p_action
      const link = typeof args?.p_link === "string" && args.p_link.trim() ? args.p_link.trim() : null
      if (action !== "delete" && action !== "move_to_link") return fail("Choose Delete or Move to link", "22023")
      if (action === "delete" ? link !== null : !link || !isHttpsLink(link)) return fail("Give a link that starts with https://", "22023")
      const item = items.find((i) => i.id === args?.p_item_id && i.status === "active")
      if (!item) return fail("Not found in your register", "P0002")
      if ((item.disposition ?? null) === action && (item.dispositionLink ?? null) === link) return ok({ ok: true, changed: false })
      st.decisions.push({ id: `dec-mock-${st.decisions.length + 1}`, itemId: item.id, action, link, decidedAt: now.toISOString(), canUndo: true, undone: false })
      show(item)
      log("decision_recorded", action === "delete" ? "Recorded a decision: delete" : "Recorded a decision: move to a link")
      return ok({ ok: true, changed: true })
    }
    case "dpdp_decision_undo": {
      const d = st.decisions.find((x) => x.id === args?.p_decision_id)
      const item = d && items.find((i) => i.id === d.itemId)
      if (!d || !item) return fail("Not found in your register", "P0002")
      if (live(st, item.id) !== d || !fresh(d)) return fail("This can no longer be undone", "22023")
      d.undone = true
      show(item)
      log("decision_undone", "Undid a decision")
      return ok({ ok: true })
    }
    default: return fail(`Unknown RPC ${fn}`, "PGRST202")
  }
}
