// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003   Date: 2026-12-25
// Purpose: migration 0798 for the OFFLINE MOCK client, so the screens work without a database. Nothing here runs against real data.
import type { IcpMockHost } from "./icp-mock"
import { proveState } from "./icp-prove-mock"
import type { Followups, NoticeInput, Reviews } from "./followups"

export type FollowupMockState = {
  firstReply: Record<string, string>
  extra: Record<string, { locationZone?: string; retentionStart?: string; childExemptionReason?: string }>
  told: Record<string, string>
  notice: Record<string, NoticeInput>
  renewals: Record<string, { obligationId: string | null; renewOn: string | null }>
}
type Result = { data: unknown; error: null } | { data: null; error: { message: string; code?: string } }
const ok = (data: unknown): Result => ({ data, error: null })
const fail = (message: string, code?: string): Result => ({ data: null, error: { message, code } })

export function followupState(host: IcpMockHost): FollowupMockState {
  const ps = proveState(host)
  return (ps.followups ??= { firstReply: {}, extra: {}, told: {}, notice: {}, renewals: {} })
}

export function followupsRpc(host: IcpMockHost, fn: string, args: Record<string, unknown> | undefined, now = new Date()): Result | null {
  const s = () => followupState(host)
  const today = now.toISOString().slice(0, 10)
  const lateFrom = new Date(now.getTime() - 14 * 86_400_000).toISOString().slice(0, 10)
  switch (fn) {
    case "dpdp_icp_followups": {
      const ps = proveState(host)
      const items = (host.icp?.items ?? []).filter((i) => i.status === "active")
      const out: Followups = {
        isOwner: true,
        requests: ps.requests.map((r) => ({ ref: r.ref, firstReplyOn: s().firstReply[r.ref] ?? null, firstReplyLate: r.state === "open" && !s().firstReply[r.ref] && !!r.receivedOn && r.receivedOn < lateFrom })),
        items: items.map((i) => ({ id: i.id, name: i.name, kind: i.kind, locationZone: s().extra[i.id]?.locationZone ?? null, retentionStart: s().extra[i.id]?.retentionStart ?? null, retentionDays: i.retentionDays, children: i.children === true, lawfulBasis: i.lawfulBasis, childExemptionReason: s().extra[i.id]?.childExemptionReason ?? null })),
        erasures: ps.erasures.map((e) => ({ id: e.id, toldOn: s().told[e.id] ?? null, needsTold: false, recipients: null })),
        breaches: ps.breaches.map((b) => { const n = s().notice[b.id] ?? {}; return { id: b.id, consequences: n.consequences ?? null, steps: n.steps ?? null, personCanDo: n.personCanDo ?? null, contact: n.contact ?? null, sentOn: n.sentOn ?? null, sentCount: n.sentCount ?? null } }),
        renewals: Object.entries(s().renewals).map(([evidenceId, r]) => ({ evidenceId, obligationId: r.obligationId, job: null, renewOn: r.renewOn, due: !!r.renewOn && r.renewOn <= today })),
        jobs: [],
      }
      return ok(out)
    }
    case "dpdp_icp_reviews": return ok({ canSign: false, reviews: [] } satisfies Reviews)
    case "dpdp_icp_first_reply": {
      const ref = String(args?.p_ref ?? "")
      if (!proveState(host).requests.some((r) => r.ref === ref) || s().firstReply[ref]) return fail("That request was not found or already has a first reply on record", "P0002")
      s().firstReply[ref] = today
      return ok({ ok: true })
    }
    case "dpdp_icp_item_extra": {
      const id = String(args?.p_item_id ?? "")
      s().extra[id] = { ...s().extra[id], ...(args?.p as FollowupMockState["extra"][string]) }
      return ok({ ok: true })
    }
    case "dpdp_icp_erasure_told": s().told[String(args?.p_erasure_id)] = String(args?.p_on); return ok({ ok: true })
    case "dpdp_icp_breach_notice": {
      const id = String(args?.p_breach_id ?? "")
      const next = { ...s().notice[id], ...(args?.p as NoticeInput) }
      if ((next.sentOn || next.sentCount !== undefined) && !(next.consequences && next.steps && next.personCanDo && next.contact)) return fail("Fill all four parts of the notice before recording that it was sent", "22023")
      s().notice[id] = next
      return ok({ ok: true })
    }
    case "dpdp_icp_evidence_renewal": s().renewals[String(args?.p_evidence_id)] = { obligationId: (args?.p_obligation_id as string | null) ?? null, renewOn: (args?.p_renew_on as string | null) ?? null }; return ok({ ok: true })
    case "dpdp_icp_review_sign": return fail("Only a reviewer from the firm can sign off a review", "42501")
    default: return null
  }
}
