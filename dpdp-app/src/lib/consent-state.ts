// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-005   Date: 2026-12-25
// Purpose: what the consent box shows. The reply contacts and the consent requests are read separately, so that one being
// unavailable (after migration 0799 is rolled back, the requests are and the contacts are not) does not hide the other.
export type ConsentState<C> = { isOwner: boolean; campaigns: C[]; contacts: Record<string, string>; available: boolean }
type Call = <T>(fn: string, args: Record<string, unknown>) => Promise<T>

export async function readConsentState<C>(call: Call, orgId: string): Promise<ConsentState<C>> {
  const [requests, contacts] = await Promise.allSettled([
    call<{ isOwner: boolean; campaigns: C[] }>("dpdp_consent_campaigns", { p_org_id: orgId }),
    call<Record<string, string>>("dpdp_icp_reply_contacts", { p_org_id: orgId }),
  ])
  return {
    ...(requests.status === "fulfilled" && Array.isArray(requests.value?.campaigns) ? { ...requests.value, available: true } : { isOwner: false, campaigns: [], available: false }),
    contacts: contacts.status === "fulfilled" ? (contacts.value ?? {}) : {},
  }
}
