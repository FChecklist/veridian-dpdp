import type { ContactKind } from "./dpdp-onepage/job-actions"
import type { IcpItem, IcpItemInput, IcpStage, IcpStatus } from "@/lib/icp"
import { grievanceOfficerDueOn, type BreachInput, type BreachUpdate, type ErasureInput, type EvidenceInput, type EvidencePack, type ProveOverview, type RequestInput, type RequestOutcome } from "@/lib/icp-prove"
import type { GroupAnswerKind, ObligationRow, ViewerContext } from "@/lib/dpdp-onepage/view-model"
import type { DpdpClient, RpcError } from "./client"
import type {
  AiActionUndoPayload, AiDraftConfirmPayload, AiDraftPreviewPayload, AiLinkListItem, AiLinkPayload, AiLinkWarning, AiWorkLinkCreated,
  AreaAssignmentWire, AreaPayload, BillingStatusPayload, CaClientWire, ConfirmSetupPayload,
  CreateClientPayload, CreateMyOrgPayload, EmailActionPreview, EmailActionResult, FirstVisitPayload, GroupAnswerPayload, HistoryEntryWire, MyPagePayload,
  ConsentAnswersResult, ConsentWithdrawResult, JoinOrgResult, PendingMember, PendingOwnerInvite, MyDataPayload, RightKind, RightResult, OrgInviteLinkPayload, OrgSetupPayload, ParentConsentPreview, ParentConsentResult, ReferralCodePayload, ReferralSummaryPayload, SharePressPayload, UnsubscribeResult,
  ApprovePaymentResult, PendingClaimWire, RejectPaymentResult,
  DataExportPayload, MyAccountPayload, OpenAccountPayload, DeclaredFirmWire, PlatformModePayload, SaveProfilePayload, PlanWirePayload, PayInterval, ProfessionalBody,
  AdminMarkPaidResult, AdminPartnerRow, AdminPartnerSettings, AdminPayoutRun, PartnerDashboardPayload, PartnerDetailsInput, PartnerStatementPayload, PartnerStatus,
} from "./rpc-types"
import { SITE_ORIGIN } from "./site-origin.mjs"
import { TERMS_VERSION } from "./terms"
import { PAYMENT_UNCONFIRMED } from "./payer-wording"

// Only reached from inside /app/ (never the public marketing surface --
// check-two-doors.mjs's own wall only scans publicSurfaceFiles(), which
// this module is not part of), so referencing the project's own
// functions/v1 URL directly here is safe.
const SUPABASE_FUNCTIONS_URL = `${(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "")}/functions/v1`

export class RpcFailure extends Error {
  code?: string
  /** Postgres's HINT. The database sends 'consent-required' here when a Terms box was not ticked (drizzle/0748). */
  hint?: string
  constructor(err: RpcError) {
    super(err.message)
    this.name = "RpcFailure"
    this.code = err.code
    this.hint = err.hint
  }
}

export type MyPage = Omit<MyPagePayload, "rows"> & { rows: ObligationRow[] }

/** dpdp_my_page for the caller's newest membership, or for one org they belong to (the CA opening a client). */
export async function fetchMyPage(client: DpdpClient, orgId?: string | null): Promise<MyPage> {
  const { data, error } = await client.rpc("dpdp_my_page", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  const page = data as MyPagePayload
  return { ...page, rows: page.rows.map((r) => ({ ...r, due: new Date(r.due) })) }
}

export async function markDone(client: DpdpClient, obligationId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_mark_done", { p_obligation_id: obligationId })
  if (error) throw new RpcFailure(error)
}

export async function acknowledgeWelcome(client: DpdpClient, orgId?: string | null): Promise<void> {
  const { error } = await client.rpc("dpdp_acknowledge_welcome", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
}

export async function flagNotMe(client: DpdpClient, orgId?: string | null): Promise<void> {
  const { error } = await client.rpc("dpdp_flag_not_me", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
}

export function viewerContext(v: MyPagePayload["viewer"]): ViewerContext {
  return { kind: v.kind, me: v.email, caSub: v.caSub ?? undefined }
}

// ---------------------------------------------------------------------
// WO-DPDP-011 Step 3: the owner's page (drizzle/0605).
// ---------------------------------------------------------------------

export type Area = AreaPayload
export type AreaAssignment = AreaAssignmentWire
export type HistoryItem = Omit<HistoryEntryWire, "occurredAt"> & { occurredAt: Date }

/** areasForProduct(): the first-visit wizard's rows for this org's product. */
export async function fetchAreas(client: DpdpClient, product: "firm" | "institution"): Promise<Area[]> {
  const { data, error } = await client.rpc("dpdp_areas_for_product", { p_product: product })
  if (error) throw new RpcFailure(error)
  return data as Area[]
}

/** completeOwnerFirstVisit(): saves step 2's answers and stamps the owner's first visit. Owner-only. */
export async function completeOwnerFirstVisit(client: DpdpClient, orgId: string, assignments: AreaAssignment[]): Promise<FirstVisitPayload> {
  const { data, error } = await client.rpc("dpdp_complete_owner_first_visit", { p_org_id: orgId, p_assignments: assignments })
  if (error) throw new RpcFailure(error)
  return data as FirstVisitPayload
}

/** assignObligation() with the WO-011 §4 fix: the named person gets a membership too. Owner-only. */
export async function assignPerson(client: DpdpClient, obligationId: string, email: string): Promise<void> {
  const { error } = await client.rpc("dpdp_assign_person", { p_obligation_id: obligationId, p_email: email })
  if (error) throw new RpcFailure(error)
}

/** 0773: record what kind of contact a person is. Owners of the organisation, and the firm that set it up, only. */
export async function setContactKind(client: DpdpClient, orgId: string, email: string, kind: ContactKind): Promise<void> {
  const { error } = await client.rpc("dpdp_set_contact_kind", { p_org_id: orgId, p_email: email, p_kind: kind })
  if (error) throw new RpcFailure(error)
}

/** "Doesn't apply" for one job -- the owner or the person it's assigned to. */
export async function markNotApplicable(client: DpdpClient, obligationId: string, reason?: string): Promise<void> {
  const { error } = await client.rpc("dpdp_mark_not_applicable", { p_obligation_id: obligationId, p_reason: reason ?? null })
  if (error) throw new RpcFailure(error)
}

/** Change when one job is due (drizzle/0666). Owner-only; a finished or not-applicable job is refused; the date must be within 30 days back and 400 ahead. `dueOn` is YYYY-MM-DD. */
export async function setDueDate(client: DpdpClient, obligationId: string, dueOn: string): Promise<void> {
  const { error } = await client.rpc("dpdp_set_due_date", { p_obligation_id: obligationId, p_due_on: dueOn })
  if (error) throw new RpcFailure(error)
}

/** Add a note to one job's history (drizzle/0666): anyone who can see the job. 1-1000 characters; the history is append-only, so a note cannot be edited or removed. */
export async function addNote(client: DpdpClient, obligationId: string, text: string): Promise<void> {
  const { error } = await client.rpc("dpdp_add_note", { p_obligation_id: obligationId, p_text: text })
  if (error) throw new RpcFailure(error)
}

/** listOnePageHistory(): the org's events, newest first (the RPC caps at 50; the UI shows 15). */
export async function fetchHistory(client: DpdpClient, orgId?: string, limit = 15): Promise<HistoryItem[]> {
  const { data, error } = await client.rpc("dpdp_org_history", { p_limit: limit, ...(orgId ? { p_org_id: orgId } : {}) })
  if (error) throw new RpcFailure(error)
  return (data as HistoryEntryWire[]).map((h) => ({ ...h, occurredAt: new Date(h.occurredAt) }))
}

// ---------------------------------------------------------------------
// The weekly ICP routine (drizzle/0761): Identify, Classify, Prove. Every call throws RpcFailure with the database's own plain sentence.
// ---------------------------------------------------------------------
export async function fetchIcpStatus(client: DpdpClient, orgId: string): Promise<IcpStatus> {
  const { data, error } = await client.rpc("dpdp_icp_status", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return data as IcpStatus
}
export async function fetchIcpRegister(client: DpdpClient, orgId: string): Promise<IcpItem[]> {
  const { data, error } = await client.rpc("dpdp_icp_register", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return (data ?? []) as IcpItem[]
}
export async function saveIcpItem(client: DpdpClient, orgId: string, item: IcpItemInput): Promise<IcpItem> {
  const { data, error } = await client.rpc("dpdp_icp_save_item", { p_org_id: orgId, p_item: item })
  if (error) throw new RpcFailure(error)
  return (data as { item: IcpItem }).item
}
export async function retireIcpItem(client: DpdpClient, orgId: string, itemId: string, reason: string): Promise<void> {
  const { error } = await client.rpc("dpdp_icp_retire_item", { p_org_id: orgId, p_item_id: itemId, p_reason: reason })
  if (error) throw new RpcFailure(error)
}
/** "Still true": with no ids, every active line is confirmed for this week. */
export async function confirmIcpItems(client: DpdpClient, orgId: string, itemIds?: string[]): Promise<number> {
  const { data, error } = await client.rpc("dpdp_icp_confirm_items", { p_org_id: orgId, ...(itemIds ? { p_item_ids: itemIds } : {}) })
  if (error) throw new RpcFailure(error)
  return (data as { confirmed: number }).confirmed
}
export async function startIcpRegister(client: DpdpClient, orgId: string): Promise<number> {
  const { data, error } = await client.rpc("dpdp_icp_starter", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return (data as { added: number }).added
}
export async function applyIcpRules(client: DpdpClient, orgId: string): Promise<number> {
  const { data, error } = await client.rpc("dpdp_icp_apply_rules", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return (data as { reopened: number }).reopened
}
/** outcome "ok" signs the stage off; "skipped" records "nothing new this week" (Identify) or "nothing to attach this week" (Prove). */
export async function signOffIcpStage(client: DpdpClient, orgId: string, stage: IcpStage, note?: string, outcome: "ok" | "skipped" = "ok"): Promise<void> {
  const { error } = await client.rpc("dpdp_icp_log", { p_org_id: orgId, p_stage: stage, p_outcome: outcome, p_note: note ?? null })
  if (error) throw new RpcFailure(error)
}

// ---------------------------------------------------------------------
// PROVE (drizzle/0762): evidence, breaches, requests and grievances, erasures, the evidence pack.
// ---------------------------------------------------------------------
export async function fetchProveOverview(client: DpdpClient, orgId: string): Promise<ProveOverview> {
  const { data, error } = await client.rpc("dpdp_icp_prove_overview", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return data as ProveOverview
}
export async function addEvidence(client: DpdpClient, orgId: string, input: EvidenceInput): Promise<string> {
  const { data, error } = await client.rpc("dpdp_icp_evidence_add", { p_org_id: orgId, p: input })
  if (error) throw new RpcFailure(error)
  return (data as { id: string }).id
}
export async function withdrawEvidence(client: DpdpClient, orgId: string, evidenceId: string, reason: string): Promise<void> {
  const { error } = await client.rpc("dpdp_icp_evidence_withdraw", { p_org_id: orgId, p_evidence_id: evidenceId, p_reason: reason })
  if (error) throw new RpcFailure(error)
}
export async function logBreach(client: DpdpClient, orgId: string, input: BreachInput): Promise<string> {
  const { data, error } = await client.rpc("dpdp_icp_breach_log", { p_org_id: orgId, p: input })
  if (error) throw new RpcFailure(error)
  return (data as { id: string }).id
}
export async function updateBreach(client: DpdpClient, orgId: string, breachId: string, input: BreachUpdate): Promise<void> {
  const { error } = await client.rpc("dpdp_icp_breach_update", { p_org_id: orgId, p_breach_id: breachId, p: input })
  if (error) throw new RpcFailure(error)
}
// Project: DPDP (P07)   Version: 0.3.0   Change ID: CHG-DPDP-20261221-001   Date: 2026-12-21
// logRequest: a grievance always goes to the database with an officer target date (30 days after it arrived when the caller gives none). BRD batch 1, item 3.
export async function logRequest(client: DpdpClient, orgId: string, input: RequestInput): Promise<{ ref: string; dueOn: string }> {
  // "Today" in India (UTC+5:30) when the caller gives no arrival date, so the 30 days start on the right day.
  const istToday = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)
  const p: RequestInput = input.type === "grievance"
    ? { ...input, officerDueOn: grievanceOfficerDueOn(input.receivedOn ?? istToday, input.officerDueOn) }
    : input
  const { data, error } = await client.rpc("dpdp_icp_request_log", { p_org_id: orgId, p })
  if (error) throw new RpcFailure(error)
  return data as { ref: string; dueOn: string }
}
export async function closeRequest(client: DpdpClient, orgId: string, ref: string, outcome: RequestOutcome): Promise<void> {
  const { error } = await client.rpc("dpdp_icp_request_close", { p_org_id: orgId, p_ref: ref, p_outcome: outcome })
  if (error) throw new RpcFailure(error)
}
export async function logErasure(client: DpdpClient, orgId: string, input: ErasureInput): Promise<string> {
  const { data, error } = await client.rpc("dpdp_icp_erasure_log", { p_org_id: orgId, p: input })
  if (error) throw new RpcFailure(error)
  return (data as { id: string }).id
}
export async function closeErasure(client: DpdpClient, orgId: string, erasureId: string, input: { state: "done" | "not_needed"; doneOn?: string; method?: string }): Promise<void> {
  const { error } = await client.rpc("dpdp_icp_erasure_close", { p_org_id: orgId, p_erasure_id: erasureId, p: input })
  if (error) throw new RpcFailure(error)
}
export async function fetchEvidencePack(client: DpdpClient, orgId: string): Promise<EvidencePack> {
  const { data, error } = await client.rpc("dpdp_icp_evidence_pack", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return data as EvidencePack
}

// ---------------------------------------------------------------------
// WO-DPDP-011 Step 5: the remaining WO-010 flows (drizzle/0609), the Step 4
// token pages (drizzle/0606) and the AI link (drizzle/0607).
// ---------------------------------------------------------------------

export type CaClient = CaClientWire

/** answerGroupObligation(): one member's private answer on a group job; the RPC rolls progress up and closes the job once everyone has answered. */
export async function answerGroup(client: DpdpClient, obligationId: string, answer: GroupAnswerKind): Promise<GroupAnswerPayload> {
  const { data, error } = await client.rpc("dpdp_answer_group", { p_obligation_id: obligationId, p_answer: answer })
  if (error) throw new RpcFailure(error)
  return data as GroupAnswerPayload
}

/** listCaClientOrgs(): every org where the caller is named CA partner/manager. Empty for everyone else. */
export async function fetchMyClients(client: DpdpClient): Promise<CaClient[]> {
  const { data, error } = await client.rpc("dpdp_my_clients")
  if (error) throw new RpcFailure(error)
  return data as CaClient[]
}

/** "+ Add a client" / "Set it up for them": a new client org with its jobs, the caller as CA partner, optionally the owner by email. */
export async function createClientOrg(client: DpdpClient, name: string, product: "firm" | "institution", ownerEmail?: string): Promise<CreateClientPayload> {
  const { data, error } = await client.rpc("dpdp_create_client_org", { p_name: name, p_product: product, p_owner_email: ownerEmail?.trim() || null })
  if (error) throw new RpcFailure(error)
  const made = data as CreateClientPayload
  // 0772: queue the owner's invite. The client is already made, so a failure here (for example before 0772 is applied)
  // must not be reported as a failed "Add a client"; the invite then stays at "created".
  if (made.ownerMembershipId) await client.rpc("dpdp_queue_owner_invite", { p_org_id: made.orgId, p_membership_id: made.ownerMembershipId })
  return made
}

/** NOT used by the app any more (it calls openAccount below). Since drizzle/0748 the database refuses this call unless the K2 Terms box is ticked, so a direct call without it fails with consent-required. "Open my organisation": a signed-in visitor with no organisation opens their own and becomes its owner (drizzle/0654). referralCode (WO-DPDP-016, drizzle/0655) is the ?ref=<code> this visitor arrived with, if any -- a bad/unknown code is ignored server-side, never fails the signup. */
export async function createMyOrg(client: DpdpClient, name: string, product: "firm" | "institution", referralCode?: string | null): Promise<CreateMyOrgPayload> {
  const { data, error } = await client.rpc("dpdp_create_my_org", { p_name: name, p_product: product, p_referral_code: referralCode?.trim() || null })
  if (error) throw new RpcFailure(error)
  return data as CreateMyOrgPayload
}

// ---------------------------------------------------------------------
// Open an account, the plans, firm verification and the locked-screen actions (drizzle/0734).
// ---------------------------------------------------------------------

export type OpenAccountInput = {
  accountType: "firm" | "institution"
  orgName: string
  professionalBody?: ProfessionalBody | null
  registrationNo?: string | null
  referralCode?: string | null
  partnerCode?: string | null
  sourceTag?: string | null
  /** When the visitor first touched the link that brought them here (first link wins; older than 30 days is ignored by the server). */
  firstSeenAt?: string | null
  billingContactEmail?: string | null
  /** The K2 box ("I have read and agree to the Terms & Conditions and the Privacy Policy."). The database refuses the sign-up unless it is true. */
  termsAccepted: boolean
}

/** "Open my account": the organisation, its first-visit jobs and the account (type, plan, price, source) in one call. No payment. Needs the K2 box ticked (drizzle/0748). */
export async function openAccount(client: DpdpClient, i: OpenAccountInput): Promise<OpenAccountPayload> {
  const { data, error } = await client.rpc("dpdp_open_account", {
    p_account_type: i.accountType, p_org_name: i.orgName,
    p_professional_body: i.professionalBody ?? null, p_registration_no: i.registrationNo?.trim() || null,
    p_referral_code: i.referralCode?.trim() || null, p_partner_code: i.partnerCode?.trim() || null,
    p_source_tag: i.sourceTag?.trim() || null, p_first_seen_at: i.firstSeenAt ?? null,
    p_billing_contact_email: i.billingContactEmail?.trim() || null,
    p_terms_version: TERMS_VERSION, p_terms_accepted: i.termsAccepted === true,
  })
  if (error) throw new RpcFailure(error)
  return data as OpenAccountPayload
}

/** The plans with today's price for a new sign-up. Public prices. */
export async function fetchPublicPlans(client: DpdpClient): Promise<PlanWirePayload[]> {
  const { data, error } = await client.rpc("dpdp_public_plans", {})
  if (error) throw new RpcFailure(error)
  return (data as PlanWirePayload[] | null) ?? []
}

/** The account's state for ANY member, and money for the owner. Works while the account is locked (it is one of the always-open actions). */
export async function fetchMyAccount(client: DpdpClient, orgId?: string | null): Promise<MyAccountPayload> {
  const { data, error } = await client.rpc("dpdp_my_account", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as MyAccountPayload
}

/** Everything on the account page is optional. A value that does not fit comes back in `ignored`; nothing is ever refused for it. `practitionerDeclared` is the free own-use plan's tick. */
export async function saveProfile(client: DpdpClient, profile: Record<string, unknown>, orgId?: string | null): Promise<SaveProfilePayload> {
  const { data, error } = await client.rpc("dpdp_account_save_profile", { p_profile: profile, ...(orgId ? { p_org_id: orgId } : {}) })
  if (error) throw new RpcFailure(error)
  return data as SaveProfilePayload
}

/** Test / Live mode: readable by anyone. A failure reads as LIVE (a banner must never appear by mistake). */
export async function fetchPlatformMode(client: DpdpClient): Promise<PlatformModePayload> {
  const { data, error } = await client.rpc("dpdp_platform_mode", {})
  if (error || !data) return { mode: "LIVE", test: false }
  return data as PlatformModePayload
}

/** Platform owner only (the server refuses everyone else). Audited. */
export async function ownerSetMode(client: DpdpClient, mode: "TEST" | "LIVE", reason?: string): Promise<PlatformModePayload> {
  const { data, error } = await client.rpc("dpdp_owner_set_mode", { p_mode: mode, p_reason: reason?.trim() || null })
  if (error) throw new RpcFailure(error)
  const d = data as { mode: "TEST" | "LIVE" }
  return { mode: d.mode, test: d.mode === "TEST" }
}

/** A labelled test payment on a test account, only while the platform is in Test mode. Never touches Razorpay. */
export async function testPayment(client: DpdpClient, interval: PayInterval, orgId?: string | null): Promise<void> {
  const { error } = await client.rpc("dpdp_test_payment", { p_interval: interval, ...(orgId ? { p_org_id: orgId } : {}) })
  if (error) throw new RpcFailure(error)
}

/** Platform owner only: delete every test organisation and its data (never the audit rows). */
export async function ownerPurgeTestData(client: DpdpClient): Promise<{ organisationsDeleted: number; remainingOrganisations: number }> {
  const { data, error } = await client.rpc("dpdp_owner_purge_test_data", { p_confirm: "PURGE TEST DATA" })
  if (error) throw new RpcFailure(error)
  return data as { organisationsDeleted: number; remainingOrganisations: number }
}

/** Platform owner only: the addresses Test mode may still e-mail. */
export async function ownerMailAllowlist(client: DpdpClient, action: "list" | "add" | "remove", email?: string): Promise<Array<{ email: string; note: string | null }>> {
  const { data, error } = await client.rpc("dpdp_owner_mail_allowlist", { p_action: action, p_email: email?.trim() || null })
  if (error) throw new RpcFailure(error)
  return (data as { addresses: Array<{ email: string; note: string | null }> }).addresses
}

export async function choosePlan(client: DpdpClient, planKey: string, interval: "month" | "year", orgId?: string | null): Promise<void> {
  const { error } = await client.rpc("dpdp_account_choose_plan", { p_plan_key: planKey, p_interval: interval, ...(orgId ? { p_org_id: orgId } : {}) })
  if (error) throw new RpcFailure(error)
}

/** Always open, even when payment is due: the owner takes their data away. */
export async function lockedDownload(client: DpdpClient, orgId?: string | null): Promise<DataExportPayload> {
  const { data, error } = await client.rpc("dpdp_locked_download", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as DataExportPayload
}

/** Always open: record a personal data breach (the 72-hour board clock starts now). */
export async function lockedRecordBreach(client: DpdpClient, description: string, orgId?: string | null): Promise<{ ok: true; breachId: string; boardDeadline: string }> {
  const { data, error } = await client.rpc("dpdp_locked_record_breach", { p_description: description, ...(orgId ? { p_org_id: orgId } : {}) })
  if (error) throw new RpcFailure(error)
  return data as { ok: true; breachId: string; boardDeadline: string }
}

/** Always open: answer a grievance (by its reference). Owner only. */
export async function lockedAnswerGrievance(client: DpdpClient, grievanceRef: string, decision: string, orgId?: string | null): Promise<void> {
  const { error } = await client.rpc("dpdp_locked_answer_grievance", { p_grievance_id: grievanceRef, p_decision: decision, ...(orgId ? { p_org_id: orgId } : {}) })
  if (error) throw new RpcFailure(error)
}

/** Platform owner only: the firms that declared themselves practitioners (live accounts by default; "test" or "all" on request). */
export async function ownerDeclaredFirms(client: DpdpClient, mode: "live" | "test" | "all" = "live"): Promise<DeclaredFirmWire[]> {
  const { data, error } = await client.rpc("dpdp_owner_declared_firms", { p_mode: mode })
  if (error) throw new RpcFailure(error)
  return (data as DeclaredFirmWire[] | null) ?? []
}

/** Platform owner only: move a firm to a paid plan after an abuse review. Audited. */
export async function ownerDowngradeFirm(client: DpdpClient, orgId: string, note?: string): Promise<void> {
  const { error } = await client.rpc("dpdp_owner_downgrade_firm", { p_org_id: orgId, p_note: note?.trim() || null })
  if (error) throw new RpcFailure(error)
}

/** Platform owner only: the money was seen. Sets paid-until (the date is optional: the server computes it). */
export async function ownerMarkPaid(client: DpdpClient, orgId: string, interval: PayInterval, opts?: { amountPaise?: number | null; paidUntil?: string | null; reference?: string; note?: string }): Promise<void> {
  const { error } = await client.rpc("dpdp_owner_mark_paid", {
    p_org_id: orgId, p_interval: interval, p_amount_paise: opts?.amountPaise ?? null, p_paid_until: opts?.paidUntil ?? null,
    p_reference: opts?.reference?.trim() || null, p_note: opts?.note?.trim() || null,
  })
  if (error) throw new RpcFailure(error)
}

/** 0810 (DP-03): send the pending owner's invitation e-mail once more. */
export async function resendOwnerInvite(client: DpdpClient, orgId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_resend_owner_invite", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
}

/** 0811 (DP-12): the firm names, or changes, a client's owner who has not accepted yet. */
export async function setClientOwner(client: DpdpClient, orgId: string, email: string): Promise<void> {
  const { error } = await client.rpc("dpdp_set_client_owner", { p_org_id: orgId, p_owner_email: email })
  if (error) throw new RpcFailure(error)
}

/** 0812 (DP-39): the owner's name and one firm colleague. */
export async function setClientContacts(client: DpdpClient, orgId: string, c: { ownerName?: string; colleagueName?: string; colleagueEmail?: string }): Promise<void> {
  if (!c.ownerName && !c.colleagueEmail) return
  const { error } = await client.rpc("dpdp_set_client_contacts", { p_org_id: orgId, p_owner_name: c.ownerName ?? "", p_colleague_name: c.colleagueName ?? "", p_colleague_email: c.colleagueEmail ?? "" })
  if (error) throw new RpcFailure(error)
}

/** Who set this org up, and whether its owner has confirmed -- decides the owner's first screen. */
export async function fetchOrgSetup(client: DpdpClient, orgId?: string | null): Promise<OrgSetupPayload> {
  const { data, error } = await client.rpc("dpdp_org_setup", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as OrgSetupPayload
}

/** "Looks right -- confirm": the owner's own act on a list their CA set up. Owner-only. */
export async function ownerConfirmSetup(client: DpdpClient, orgId?: string | null): Promise<ConfirmSetupPayload> {
  const { data, error } = await client.rpc("dpdp_owner_confirm_setup", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as ConfirmSetupPayload
}

/** dpdp_create_ai_link (0607): the token comes back exactly once; any previous live link is revoked. */
export async function createAiLink(client: DpdpClient, orgId?: string | null, ttlHours?: number): Promise<AiLinkPayload> {
  const { data, error } = await client.rpc("dpdp_create_ai_link", { ...(orgId ? { p_org_id: orgId } : {}), ...(ttlHours ? { p_ttl_hours: ttlHours } : {}) })
  if (error) throw new RpcFailure(error)
  return data as AiLinkPayload
}

/** The URL a person pastes into a chatbox: this host's /ai/<token>, which functions/ai/[token].ts serves as real text/html. */
export function aiLinkUrl(token: string): string {
  return `${SITE_ORIGIN}/ai/${token}`
}

/** dpdp_ai_draft_preview (0607): what a draft would do. The caller must be the draft's own membership. */
export async function aiDraftPreview(client: DpdpClient, draftId: string, confirmToken: string): Promise<AiDraftPreviewPayload> {
  const { data, error } = await client.rpc("dpdp_ai_draft_preview", { p_draft_id: draftId, p_confirm_token: confirmToken })
  if (error) throw new RpcFailure(error)
  return data as AiDraftPreviewPayload
}

/** dpdp_confirm_ai_draft (0607): the one place a draft takes effect, under the signed-in person's own authority. */
export async function confirmAiDraft(client: DpdpClient, draftId: string, confirmToken: string): Promise<AiDraftConfirmPayload> {
  const { data, error } = await client.rpc("dpdp_confirm_ai_draft", { p_draft_id: draftId, p_confirm_token: confirmToken })
  if (error) throw new RpcFailure(error)
  return data as AiDraftConfirmPayload
}

// ---------------------------------------------------------------------
// WO-DPDP-013 Part 1: the AI WORK link (drizzle/0610). The Copy-AI-link
// screen (WO-013 §4 item 6, a separate work item) consumes these.
// ---------------------------------------------------------------------

/** The numbers for the warning sentence shown BEFORE "Copy link": "<jobs> jobs and the names and emails of <people> people". */
export async function aiLinkWarning(client: DpdpClient, orgId?: string | null): Promise<AiLinkWarning> {
  const { data, error } = await client.rpc("dpdp_ai_link_warning", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as AiLinkWarning
}

/** "Copy AI link": level 0 (read, analyse, report) or 1 (small edits, directly); other people's emails hidden or not; lasts 1, 7 or 30 days. The token comes back exactly once. */
export async function createAiWorkLink(
  client: DpdpClient, opts: { level?: 0 | 1; hideEmails?: boolean; days?: 1 | 7 | 30; label?: string | null; orgId?: string | null } = {},
): Promise<AiWorkLinkCreated> {
  const { data, error } = await client.rpc("dpdp_ai_link_create", {
    p_level: opts.level ?? 0,
    p_hide_emails: opts.hideEmails ?? true,
    p_days: opts.days ?? 7,
    p_label: opts.label?.trim() || null,
    ...(opts.orgId ? { p_org_id: opts.orgId } : {}),
  })
  if (error) throw new RpcFailure(error)
  return data as AiWorkLinkCreated
}

/** "Your AI links": every link this person made in this org, newest first. */
export async function listAiLinks(client: DpdpClient, orgId?: string | null): Promise<AiLinkListItem[]> {
  const { data, error } = await client.rpc("dpdp_ai_link_list", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as AiLinkListItem[]
}

/** Revoke one link; effective on the AI's next call. The link's own person or the owner. Idempotent. */
export async function revokeAiLink(client: DpdpClient, linkId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_ai_link_revoke", { p_id: linkId })
  if (error) throw new RpcFailure(error)
}

/** `/app/#undo=<actionId>.<token>` (POST /actions' undoUrl, later the Monday email): undo one Level 1 change within 24 hours, under the signed-in person's own authority. */
export async function undoAiAction(client: DpdpClient, actionId: string, undoToken: string): Promise<AiActionUndoPayload> {
  const { data, error } = await client.rpc("dpdp_ai_action_undo", { p_action_id: actionId, p_undo_token: undoToken })
  if (error) throw new RpcFailure(error)
  return data as AiActionUndoPayload
}

export type UndoFragment = { actionId: string; undoToken: string }

/** `/app/#undo=<actionId>.<token>`: read once on load and cleared, exactly as readDraftFragment does. */
export function readUndoFragment(): UndoFragment | null {
  const m = /^#undo=([^.&]+)\.([^&]+)$/.exec(window.location.hash)
  if (!m) return null
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
  return { actionId: decodeURIComponent(m[1]), undoToken: decodeURIComponent(m[2]) }
}

export type DraftFragment = { draftId: string; confirmToken: string }

/**
 * `/app/#draft=<draftId>.<confirmToken>` (the Edge Function's draftUrl): read
 * once on load and cleared with history.replaceState so the confirm token
 * never stays in the address bar or history. A hash that is not a draft
 * (the magic link's #access_token=..., or nothing) is left alone.
 */
export function readDraftFragment(): DraftFragment | null {
  const m = /^#draft=([^.&]+)\.([^&]+)$/.exec(window.location.hash)
  if (!m) return null
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
  return { draftId: decodeURIComponent(m[1]), confirmToken: decodeURIComponent(m[2]) }
}

/** The opaque token the Monday email / consent email put in the URL fragment (`/act/#<token>`). Never in the path or query. */
export function readFragmentToken(): string | null {
  const raw = window.location.hash.replace(/^#/, "")
  if (!raw) return null
  const m = /^(?:t|token)=(.+)$/.exec(raw)
  return decodeURIComponent(m ? m[1] : raw)
}

// The three token functions answer { ok:false, reason } rather than raising
// (drizzle/0606's own convention), so a PostgREST error here is a real
// transport/deployment problem, not a refusal.

/** What pressing the button on the /act/ page would do. Zero writes. */
export async function previewEmailAction(client: DpdpClient, token: string): Promise<EmailActionPreview> {
  const { data, error } = await client.rpc("dpdp_preview_email_action", { p_token: token })
  if (error) throw new RpcFailure(error)
  return data as EmailActionPreview
}

/** The button: spends the token and writes exactly what the in-app path writes. */
export async function applyEmailAction(client: DpdpClient, token: string, answer: GroupAnswerKind): Promise<EmailActionResult> {
  const { data, error } = await client.rpc("dpdp_apply_email_action", { p_token: token, p_answer: answer })
  if (error) throw new RpcFailure(error)
  return data as EmailActionResult
}

/** Stops the weekly email for that address; statutory notices continue. */
export async function unsubscribe(client: DpdpClient, token: string): Promise<UnsubscribeResult> {
  const { data, error } = await client.rpc("dpdp_unsubscribe", { p_token: token })
  if (error) throw new RpcFailure(error)
  return data as UnsubscribeResult
}

// ---------------------------------------------------------------------
// WO-DPDP-014 §3/§7: the share action (drizzle/0611).
// ---------------------------------------------------------------------

/** The caller's own referral code for `?ref=` on the public site -- decision-makers only (the RPC refuses everyone else with 42501). */
export async function myReferralCode(client: DpdpClient, orgId?: string | null): Promise<ReferralCodePayload> {
  const { data, error } = await client.rpc("dpdp_my_referral_code", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as ReferralCodePayload
}

/** One share_press event for WO-014 §7's "share presses per week, by role". Nothing about the person goes into it. */
export async function recordSharePress(client: DpdpClient, orgId?: string | null): Promise<SharePressPayload> {
  const { data, error } = await client.rpc("dpdp_record_share_press", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as SharePressPayload
}

// ---------------------------------------------------------------------
// WO-DPDP-016 §5: "refer and earn" -- the referrer's own view of what
// their code has earned (drizzle/0655). Any signed-in identity, matching
// the same "every email" widening dpdp__share_role got.
// ---------------------------------------------------------------------

/** This person's own code (null if they've never pressed Share / asked for one yet) and what it has earned so far. */
export async function myReferralSummary(client: DpdpClient, orgId?: string | null): Promise<ReferralSummaryPayload> {
  const { data, error } = await client.rpc("dpdp_my_referral_summary", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as ReferralSummaryPayload
}

// ---------------------------------------------------------------------
// WO-DPDP-016 Step 2: invite a colleague into MY organisation (drizzle/
// 0657) -- separate from the referral code above, which refers an entirely
// different firm for the revenue-share programme.
// ---------------------------------------------------------------------

/** Owner only (P07 0764): the organisation's join code for `?join=`. It expires 7 days after it is issued; the owner can revoke it. */
export async function myOrgInviteLink(client: DpdpClient, orgId?: string | null): Promise<OrgInviteLinkPayload> {
  const { data, error } = await client.rpc("dpdp_my_org_invite_link", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as OrgInviteLinkPayload
}

/** Redeems a `?join=` code: adds the CALLER to that code's organisation as staff. Idempotent if they already belong to it. */
export async function joinOrgViaInvite(client: DpdpClient, code: string): Promise<JoinOrgResult> {
  const { data, error } = await client.rpc("dpdp_join_org_via_invite", { p_code: code })
  if (error) throw new RpcFailure(error)
  return data as JoinOrgResult
}

// P07 0764 (drizzle/0764): a join is a request until an owner approves it. Owners
// see the waiting requests and decide them; a person invited as owner accepts that
// invitation themselves. Against a database that has not applied 0764 these calls
// fail because the function is not in the database yet; the callers below treat that as "none".

/** Owner only: people who redeemed an invite code and wait for approval. */
export async function listPendingMembers(client: DpdpClient, orgId: string): Promise<PendingMember[]> {
  const { data, error } = await client.rpc("dpdp_list_pending_members", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return (data ?? []) as PendingMember[]
}

/** Owner only: approve a waiting join request. The person becomes an active member. */
export async function approveMember(client: DpdpClient, orgId: string, membershipId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_approve_member", { p_org_id: orgId, p_membership_id: membershipId })
  if (error) throw new RpcFailure(error)
}

/** Owner only: turn down a waiting join request. The row becomes revoked. */
export async function declineMember(client: DpdpClient, orgId: string, membershipId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_decline_member", { p_org_id: orgId, p_membership_id: membershipId })
  if (error) throw new RpcFailure(error)
}

/** Owner only: withdraw a pending owner invitation (for example one sent to a mistyped address). */
export async function withdrawOwnerInvite(client: DpdpClient, orgId: string, membershipId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_withdraw_owner_invite", { p_org_id: orgId, p_membership_id: membershipId })
  if (error) throw new RpcFailure(error)
}

/** The signed-in person's own owner invitations that they have not accepted yet. */
export async function myPendingOwnerInvites(client: DpdpClient): Promise<PendingOwnerInvite[]> {
  const { data, error } = await client.rpc("dpdp_my_pending_owner_invites")
  if (error) throw new RpcFailure(error)
  return (data ?? []) as PendingOwnerInvite[]
}

/** How many join requests of the signed-in person are still waiting (0816). Fails on a database without it; callers treat that as none. */
export async function myPendingRequests(client: DpdpClient): Promise<number> {
  const { data, error } = await client.rpc("dpdp_my_pending_requests")
  if (error) throw new RpcFailure(error)
  return Number((data as { waiting?: unknown } | null)?.waiting ?? 0)
}

/** The invitee accepts an owner invitation. Only then do they get access, and they can sign. */
export async function acceptOwnerInvite(client: DpdpClient, orgId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_accept_owner_invite", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
}

// ---------------------------------------------------------------------
// WO-DPDP-016 §7-8: billing status for the owner's own page (drizzle/0655).
// Owner-only. These calls stay open even when the account is locked (drizzle/0734), so the owner can always pay.
// ---------------------------------------------------------------------

/** trial | awaiting_confirmation | active, plus the trial deadline and whatever the owner has claimed/the Owner has actually confirmed. */
export async function myBilling(client: DpdpClient, orgId?: string | null): Promise<BillingStatusPayload> {
  const { data, error } = await client.rpc("dpdp_my_billing", orgId ? { p_org_id: orgId } : undefined)
  if (error) throw new RpcFailure(error)
  return data as BillingStatusPayload
}

/** "I've paid": a claim, not a fact -- moves the org to awaiting_confirmation. Changes no access anywhere; the Owner still has to confirm the money was actually seen. reference/proofPath/note are all optional (drizzle/0658). */
export async function declarePayment(
  client: DpdpClient, interval: PayInterval, amountPaise: number, orgId?: string | null,
  proof?: { reference?: string; proofPath?: string; note?: string },
): Promise<{ ok: true; state: "awaiting_confirmation" }> {
  const { data, error } = await client.rpc("dpdp_declare_payment", {
    p_interval: interval, p_amount_paise: amountPaise, ...(orgId ? { p_org_id: orgId } : {}),
    p_reference: proof?.reference || null, p_proof_path: proof?.proofPath || null, p_note: proof?.note || null,
  })
  if (error) throw new RpcFailure(error)
  return data as { ok: true; state: "awaiting_confirmation" }
}

/** Upload the payment-proof screenshot to Storage before declaring the payment (drizzle/0658's bucket). Returns null on failure -- the reference number alone still gets recorded. */
export async function uploadPaymentProof(client: DpdpClient, orgId: string, file: File): Promise<string | null> {
  const { path } = await client.uploadPaymentProof(orgId, file)
  return path
}

/** dpdp__is_platform_admin: whether the signed-in person is VERIDIAN's own team, not any one org's owner. Used only to decide whether to render the admin review panel at all. */
export async function amIPlatformAdmin(client: DpdpClient): Promise<boolean> {
  const { data, error } = await client.rpc("dpdp__is_platform_admin", {})
  if (error) return false
  return data === true
}

/** dpdp_owner_pending_claims: every organisation awaiting confirmation, across the whole platform. Owner only. */
export async function ownerPendingClaims(client: DpdpClient): Promise<PendingClaimWire[]> {
  const { data, error } = await client.rpc("dpdp_owner_pending_claims", {})
  if (error) throw new RpcFailure(error)
  return (data as PendingClaimWire[] | null) ?? []
}

/** dpdp_owner_approve_payment: the Owner's real act -- flips the org active, records the payment, pays out any referral commission. */
export async function ownerApprovePayment(client: DpdpClient, orgId: string, note?: string): Promise<ApprovePaymentResult> {
  const { data, error } = await client.rpc("dpdp_owner_approve_payment", { p_org_id: orgId, p_note: note || null })
  if (error) throw new RpcFailure(error)
  return data as ApprovePaymentResult
}

/** dpdp_owner_reject_payment: sends the org back to a plain trial and clears the claim. */
export async function ownerRejectPayment(client: DpdpClient, orgId: string, note?: string): Promise<RejectPaymentResult> {
  const { data, error } = await client.rpc("dpdp_owner_reject_payment", { p_org_id: orgId, p_note: note || null })
  if (error) throw new RpcFailure(error)
  return data as RejectPaymentResult
}

export type OnlinePaymentStart =
  | { ok: true; hop: string; opts: Record<string, unknown>; amountPaise: number }
  /** notEnabled: the Owner has not yet added the Razorpay keys (HTTP 503). The panel then shows only the bank-transfer path. */
  | { ok: false; notEnabled: boolean; error: string }

/**
 * "Pay online": asks supabase/functions/dpdp-pay for a Razorpay ORDER for the chosen way to pay (the trial pack, a month or a year) -- the same method
 * Corporate Tambola uses. The browser then runs Razorpay's window inside the registered IT Services pay frame (lib/pay-frame.ts), so no card field and
 * no Razorpay script ever exists on our site. The amount is never sent from here: the server charges its own price (dpdp.account_charge_paise, or
 * dpdp_plan_price_paise for an organisation with no account), so a tampered browser cannot choose what it pays. Owner-only (the database refuses anyone else).
 */
export async function startOnlinePayment(client: DpdpClient, orgId: string | null | undefined, termsAccepted: boolean, interval: PayInterval): Promise<OnlinePaymentStart> {
  const token = await client.accessToken()
  if (!token) return { ok: false, notEnabled: false, error: "Sign in first" }
  try {
    // The K3 box ("I agree to the Terms and the Refund Policy.") travels with the request; the Edge Function and the database each refuse without it.
    const res = await fetch(`${SUPABASE_FUNCTIONS_URL}/dpdp-pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ interval, ...(orgId ? { orgId } : {}), termsVersion: TERMS_VERSION, termsAccepted: termsAccepted === true }),
    })
    const body = (await res.json().catch(() => ({}))) as { hop?: string; razorpay?: Record<string, unknown>; amountPaise?: number; error?: string; code?: string }
    if (res.ok && typeof body.hop === "string" && body.hop.startsWith("https://") && body.razorpay && typeof body.razorpay.order_id === "string") {
      return { ok: true, hop: body.hop, opts: body.razorpay, amountPaise: Number(body.amountPaise ?? 0) }
    }
    return { ok: false, notEnabled: res.status === 503 || body.code === "not_enabled", error: body.error || `HTTP ${res.status}` }
  } catch (e) {
    // Offline, blocked, or the function is not deployed yet: the bank-transfer path still works.
    return { ok: false, notEnabled: true, error: e instanceof Error ? e.message : String(e) }
  }
}

export type OnlinePaymentConfirm = { ok: true } | { ok: false; error: string }

/**
 * After Razorpay's window reports a signed result: the server checks the signature, asks Razorpay what really happened, and books the payment.
 * 202 = Razorpay has not finished yet, so ask again every few seconds (up to ~2 minutes). The webhook books it too if this page is closed first.
 */
export async function confirmOnlinePayment(resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }): Promise<OnlinePaymentConfirm> {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${SUPABASE_FUNCTIONS_URL}/dpdp-pay/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...resp, oneMessage: true }) })
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (res.status === 200 && body.ok) return { ok: true }
      if (res.status !== 202 && res.status !== 502) break // whatever the server said, the window has finished: one sentence only
    } catch { /* a blip: ask again */ }
    await new Promise((r) => setTimeout(r, 4000))
  }
  return { ok: false, error: `${PAYMENT_UNCONFIRMED} Payment ID: ${resp.razorpay_payment_id}` }
}

/** Fires the invoice email (supabase/functions/dpdp-invoice-email) right after approval. Best-effort: a failure here never undoes the approval. The app has NO re-send control: if this call fails, OwnerPaymentAdmin.tsx (line 56) shows a notice with the error text and the invoice must be sent another way (review B4-M1). The Edge Function records each send with the paymentId as its period key (dpdp-invoice-email/index.ts, dpdp_timer_record_email_send). */
export async function sendInvoiceEmail(client: DpdpClient, paymentId: string): Promise<{ ok: boolean; error?: string }> {
  const token = await client.accessToken()
  if (!token) return { ok: false, error: "Not signed in" }
  try {
    const res = await fetch(`${SUPABASE_FUNCTIONS_URL}/dpdp-invoice-email`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId }),
    })
    const body = await res.json().catch(() => ({}))
    return res.ok ? { ok: true } : { ok: false, error: (body as { error?: string }).error || `HTTP ${res.status}` }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** resolveConsentToken(): the parent consent page before any answer. */
export async function previewParentConsent(client: DpdpClient, token: string): Promise<ParentConsentPreview> {
  const { data, error } = await client.rpc("dpdp_parent_consent_preview", { p_token: token })
  if (error) throw new RpcFailure(error)
  return data as ParentConsentPreview
}

// ---------------------------------------------------------------------
// Sales Partner lifecycle (drizzle/0674).
// ---------------------------------------------------------------------

/** The partner's dashboard: status, masked payout details, funnel counts, money, lines. Any signed-in person. */
export async function partnerDashboard(client: DpdpClient): Promise<PartnerDashboardPayload> {
  const { data, error } = await client.rpc("dpdp_partner_dashboard")
  if (error) throw new RpcFailure(error)
  return data as PartnerDashboardPayload
}

/** Accept the partner terms (the version being shown). Creates the partner profile as "applied". */
export async function partnerAcceptTerms(client: DpdpClient, version: string, displayName?: string): Promise<{ ok: true; status: PartnerStatus; activated: boolean }> {
  const { data, error } = await client.rpc("dpdp_partner_accept_terms", { p_version: version, p_display_name: displayName?.trim() || null })
  if (error) throw new RpcFailure(error)
  return data as { ok: true; status: PartnerStatus; activated: boolean }
}

/** Save payout details (UPI id, or bank account). Never read back in full by the partner. */
export async function partnerSavePayoutDetails(client: DpdpClient, d: PartnerDetailsInput): Promise<{ ok: true; status: PartnerStatus; activated: boolean }> {
  const { data, error } = await client.rpc("dpdp_partner_save_payout_details", {
    p_method: d.method, p_upi_id: d.upiId?.trim() || null, p_account_name: d.accountName?.trim() || null,
    p_account_number: d.accountNumber?.trim() || null, p_ifsc: d.ifsc?.trim() || null, p_pan: d.pan?.trim() || null,
  })
  if (error) throw new RpcFailure(error)
  return data as { ok: true; status: PartnerStatus; activated: boolean }
}

/** The active partner's personal code (the same one the Share button hands out). */
export async function partnerGetCode(client: DpdpClient): Promise<{ code: string }> {
  const { data, error } = await client.rpc("dpdp_partner_get_code")
  if (error) throw new RpcFailure(error)
  return data as { code: string }
}

/** One month's statement, "YYYY-MM". */
export async function partnerStatement(client: DpdpClient, period: string): Promise<PartnerStatementPayload> {
  const { data, error } = await client.rpc("dpdp_partner_statement", { p_period: period })
  if (error) throw new RpcFailure(error)
  return data as PartnerStatementPayload
}

export async function adminPartnerSettings(client: DpdpClient): Promise<AdminPartnerSettings> {
  const { data, error } = await client.rpc("dpdp_admin_partner_settings")
  if (error) throw new RpcFailure(error)
  return data as AdminPartnerSettings
}

/** Any field left undefined is left as it was. Passing tdsPercent (0 included) marks the rate as set. */
export async function adminPartnerSetSettings(
  client: DpdpClient, s: { payableAfterDays?: number; payoutDay?: number; minPayoutPaise?: number; tdsPercent?: number },
): Promise<AdminPartnerSettings> {
  const { data, error } = await client.rpc("dpdp_admin_partner_set_settings", {
    p_payable_after_days: s.payableAfterDays ?? null, p_payout_day: s.payoutDay ?? null,
    p_min_payout_paise: s.minPayoutPaise ?? null, p_tds_percent: s.tdsPercent ?? null,
  })
  if (error) throw new RpcFailure(error)
  return data as AdminPartnerSettings
}

export async function adminPartnerList(client: DpdpClient): Promise<AdminPartnerRow[]> {
  const { data, error } = await client.rpc("dpdp_admin_partner_list")
  if (error) throw new RpcFailure(error)
  return (data as AdminPartnerRow[] | null) ?? []
}

export async function adminPartnerSetStatus(client: DpdpClient, identityId: string, status: "active" | "paused" | "ended", reason?: string): Promise<void> {
  const { error } = await client.rpc("dpdp_admin_partner_set_status", { p_identity_id: identityId, p_status: status, p_reason: reason ?? null })
  if (error) throw new RpcFailure(error)
}

/** The monthly payout run (read only). period "YYYY-MM"; omit for the month before this one. */
export async function adminPartnerPayoutRun(client: DpdpClient, period?: string): Promise<AdminPayoutRun> {
  const { data, error } = await client.rpc("dpdp_admin_partner_payout_run", { p_period: period ?? null })
  if (error) throw new RpcFailure(error)
  return data as AdminPayoutRun
}

/** After the money has been sent: records the UTR / reference and flips the commissions to paid. */
export async function adminPartnerMarkPaid(client: DpdpClient, period: string, identityId: string, reference: string, note?: string): Promise<AdminMarkPaidResult> {
  const { data, error } = await client.rpc("dpdp_admin_partner_mark_paid", { p_period: period, p_identity_id: identityId, p_reference: reference, p_note: note ?? null })
  if (error) throw new RpcFailure(error)
  return data as AdminMarkPaidResult
}

/** Asks the partner-mail function to send what is waiting (best effort; the cron does it every 30 minutes anyway). */
export async function flushPartnerEmails(client: DpdpClient): Promise<{ ok: boolean; error?: string }> {
  const token = await client.accessToken()
  if (!token) return { ok: false, error: "Not signed in" }
  try {
    const res = await fetch(`${SUPABASE_FUNCTIONS_URL}/dpdp-partner-email`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ job: "flush" }),
    })
    const body = await res.json().catch(() => ({}))
    return res.ok ? { ok: true } : { ok: false, error: (body as { error?: string }).error || `HTTP ${res.status}` }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** recordConsent(): Yes or No -- both are answers, both are recorded. Single use. */
export async function parentConsent(client: DpdpClient, token: string, answer: "yes" | "no"): Promise<ParentConsentResult> {
  const { data, error } = await client.rpc("dpdp_parent_consent", { p_token: token, p_answer: answer })
  if (error) throw new RpcFailure(error)
  return data as ParentConsentResult
}

/** One answer per item on the link, once (drizzle/0725). guardian is needed only when the page says the person is a child. */
export async function parentConsentAnswers(
  client: DpdpClient, token: string, answers: Record<string, "yes" | "no">, guardian: { name: string; relation: "parent" | "legal_guardian" } | null,
): Promise<ConsentAnswersResult> {
  const { data, error } = await client.rpc("dpdp_parent_consent_v2", { p_token: token, p_answers: answers, p_guardian: guardian })
  if (error) throw new RpcFailure(error)
  return data as ConsentAnswersResult
}

/** Withdraws one item with the SAME link: no new link, still works after the link has expired (drizzle/0725). */
export async function withdrawConsent(client: DpdpClient, token: string, purposeKey: string): Promise<ConsentWithdrawResult> {
  const { data, error } = await client.rpc("dpdp_consent_withdraw", { p_token: token, p_purpose_key: purposeKey })
  if (error) throw new RpcFailure(error)
  return data as ConsentWithdrawResult
}

// ---------------------------------------------------------------------
// A person's own rights (drizzle/0752).
// ---------------------------------------------------------------------

/** What we hold about the signed-in person. */
export async function myData(client: DpdpClient): Promise<MyDataPayload> {
  const { data, error } = await client.rpc("dpdp_my_data")
  if (error) throw new RpcFailure(error)
  return data as MyDataPayload
}

/** Ask for a copy of the data, a correction, or erasure. Opens a ticket the operator answers. */
export async function requestMyRight(client: DpdpClient, kind: RightKind, details: string): Promise<RightResult> {
  const { data, error } = await client.rpc("dpdp_request_my_right", { p_kind: kind, p_details: details })
  if (error) throw new RpcFailure(error)
  return data as RightResult
}

/** Name (or replace) the person who may use these rights if the signed-in person dies or cannot act. */
export async function setMyNominee(client: DpdpClient, name: string, email: string, relation: string): Promise<RightResult> {
  const { data, error } = await client.rpc("dpdp_set_my_nominee", { p_name: name, p_email: email, p_relation: relation })
  if (error) throw new RpcFailure(error)
  return data as RightResult
}

export async function clearMyNominee(client: DpdpClient): Promise<RightResult> {
  const { data, error } = await client.rpc("dpdp_clear_my_nominee")
  if (error) throw new RpcFailure(error)
  return data as RightResult
}

// Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
// The client's own policy text and Grievance Officer (drizzle/0776, 0777). The server decides who may; staff are refused.
export type PolicyState = { text: string; versions: Array<{ version: number; savedOn: string }> }
export type OfficerState = { name: string | null; email: string | null; designation: string | null }

export async function fetchPolicy(client: DpdpClient, orgId: string): Promise<PolicyState> {
  const { data, error } = await client.rpc("dpdp_policy_state", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return data as PolicyState
}
export async function savePolicy(client: DpdpClient, orgId: string, text: string): Promise<number> {
  const { data, error } = await client.rpc("dpdp_save_policy", { p_org_id: orgId, p_text: text })
  if (error) throw new RpcFailure(error)
  return (data as { version: number }).version
}
export async function fetchOfficer(client: DpdpClient, orgId: string): Promise<OfficerState> {
  const { data, error } = await client.rpc("dpdp_officer_state", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return data as OfficerState
}
export async function saveOfficer(client: DpdpClient, orgId: string, officer: { name: string; email: string; designation?: string; appointmentMode?: string }): Promise<void> {
  const { error } = await client.rpc("dpdp_save_officer", { p_org_id: orgId, p_name: officer.name, p_email: officer.email, p_designation: officer.designation ?? null, ...(officer.appointmentMode ? { p_appointment_mode: officer.appointmentMode } : {}) })
  if (error) throw new RpcFailure(error)
}

// Publish and unpublish the public page (drizzle/0778). The database refuses publishing while the owner's switch is off.
export async function publishPage(client: DpdpClient, orgId: string): Promise<{ slug: string; version: number }> {
  const { data, error } = await client.rpc("dpdp_publish_page", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return data as { slug: string; version: number }
}

// Whether the platform owner has approved this organisation's public page (drizzle/0790).
export async function fetchPageApproval(client: DpdpClient, orgId: string): Promise<boolean> {
  const { data, error } = await client.rpc("dpdp_page_approval_state", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
  return (data as { approved: boolean }).approved
}

export async function unpublishPage(client: DpdpClient, orgId: string): Promise<void> {
  const { error } = await client.rpc("dpdp_unpublish_page", { p_org_id: orgId })
  if (error) throw new RpcFailure(error)
}
