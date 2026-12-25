// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003   Date: 2026-12-25
// Purpose: the screen's calls for migration 0798 (first replies, deletion follow-up, breach notice, renewals, reviews, client exit).
// The database decides every rule; this file only names the calls and the shapes they return.
import { RpcFailure } from "./api"
import type { DpdpClient } from "./client"

export type Followups = {
  isOwner: boolean
  requests: { ref: string; firstReplyOn: string | null; firstReplyLate: boolean }[]
  items: { id: string; name: string; kind: string; locationZone: string | null; retentionStart: string | null; retentionDays: number | null; children: boolean; lawfulBasis: string | null; childExemptionReason: string | null }[]
  erasures: { id: string; toldOn: string | null; needsTold: boolean; recipients: string | null }[]
  breaches: { id: string; consequences: string | null; steps: string | null; personCanDo: string | null; contact: string | null; sentOn: string | null; sentCount: number | null }[]
  renewals: { evidenceId: string; obligationId: string | null; job: string | null; renewOn: string | null; due: boolean }[]
  jobs: { id: string; name: string }[]
}
export type Reviews = { canSign: boolean; reviews: { id: string; periodFrom: string; periodTo: string; reviewerName: string; remarks: string | null; sha256: string; signedOn: string }[] }
export type ClientRisk = { orgId: string; openRequests: number; overdueRequests: number; openBreaches: number; overdueDeletions: number; unsignedHelpers: number }
export type NoticeInput = { consequences?: string; steps?: string; personCanDo?: string; contact?: string; sentOn?: string; sentCount?: number }

export type ExitState = { orgId: string; name: string; hasFirm: boolean; pendingUntil: string | null; canCancel: boolean }

export type OwnAccountOffer = { orgId: string; name: string }

export const ZONE_LABEL: Record<string, string> = { in_india: "Inside India", outside_india: "Outside India", not_sure: "Not sure" }

async function call<T>(client: DpdpClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new RpcFailure(error)
  return data as T
}

export const fetchFollowups = (c: DpdpClient, orgId: string) => call<Followups>(c, "dpdp_icp_followups", { p_org_id: orgId })
export const fetchReviews = (c: DpdpClient, orgId: string) => call<Reviews>(c, "dpdp_icp_reviews", { p_org_id: orgId })
export const fetchClientRisks = (c: DpdpClient) => call<ClientRisk[]>(c, "dpdp_my_client_risks", {})
export const recordFirstReply = (c: DpdpClient, orgId: string, ref: string) => call(c, "dpdp_icp_first_reply", { p_org_id: orgId, p_ref: ref })
export const saveItemExtra = (c: DpdpClient, orgId: string, itemId: string, p: { locationZone?: string; retentionStart?: string; childExemptionReason?: string }) =>
  call(c, "dpdp_icp_item_extra", { p_org_id: orgId, p_item_id: itemId, p })
export const recordTold = (c: DpdpClient, orgId: string, erasureId: string, on: string) => call(c, "dpdp_icp_erasure_told", { p_org_id: orgId, p_erasure_id: erasureId, p_on: on })
export const saveBreachNotice = (c: DpdpClient, orgId: string, breachId: string, p: NoticeInput) => call(c, "dpdp_icp_breach_notice", { p_org_id: orgId, p_breach_id: breachId, p })
export const saveRenewal = (c: DpdpClient, orgId: string, evidenceId: string, obligationId: string | null, renewOn: string | null) =>
  call(c, "dpdp_icp_evidence_renewal", { p_org_id: orgId, p_evidence_id: evidenceId, p_obligation_id: obligationId, p_renew_on: renewOn })
export const signReview = (c: DpdpClient, orgId: string, p: { periodFrom: string; periodTo: string; reviewerName: string; remarks?: string }) => call(c, "dpdp_icp_review_sign", { p_org_id: orgId, p })
export const clientExit = (c: DpdpClient, orgId: string, name: string) => call<{ exportUntil: string }>(c, "dpdp_client_exit", { p_org_id: orgId, p_confirm_name: name })
export const fetchOwnAccountOffers = (c: DpdpClient) => call<OwnAccountOffer[] | null>(c, "dpdp_own_account_offers", {}).then((l) => (Array.isArray(l) ? l : []))
export const openOwnAccount = (c: DpdpClient, orgId: string, termsVersion: string, accepted: boolean) =>
  call(c, "dpdp_open_own_account", { p_org_id: orgId, p_terms_version: termsVersion, p_terms_accepted: accepted })
export const fetchExitState = (c: DpdpClient) => call<ExitState[]>(c, "dpdp_client_exit_state", {})
export const clientExitCancel = (c: DpdpClient, orgId: string) => call(c, "dpdp_client_exit_cancel", { p_org_id: orgId })
export const clientExitExport = (c: DpdpClient, orgId: string) => call<unknown>(c, "dpdp_client_exit_export", { p_org_id: orgId })

/** How urgent a client is: open breaches first, then late things, then open requests and unsigned helpers. */
export function riskScore(r: ClientRisk | undefined): number {
  if (!r) return 0
  return r.openBreaches * 1000 + (r.overdueRequests + r.overdueDeletions) * 100 + r.openRequests * 10 + r.unsignedHelpers
}
/** The counts in plain words; "Nothing open" when every count is zero. */
export function riskText(r: ClientRisk | undefined): string {
  if (!r) return "Not loaded"
  const parts = [
    r.openBreaches ? `${r.openBreaches} open breach(es)` : "",
    r.openRequests ? `${r.openRequests} open request(s), ${r.overdueRequests} late` : "",
    r.overdueDeletions ? `${r.overdueDeletions} late deletion(s)` : "",
    r.unsignedHelpers ? `${r.unsignedHelpers} helper(s) without a signed agreement` : "",
  ].filter(Boolean)
  return parts.length ? parts.join(" · ") : "Nothing open"
}
