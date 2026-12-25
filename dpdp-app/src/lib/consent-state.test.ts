/// <reference types="bun-types" />
// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-005. Reply contacts stay visible without the consent requests.
import { expect, test } from "bun:test"
import { readConsentState } from "./consent-state"

const call = (answers: Record<string, unknown>) => async <T,>(fn: string) => {
  if (!(fn in answers)) throw new Error("function not found")
  return answers[fn] as T
}

test("contacts are kept when the requests are not available, and the other way round", async () => {
  const onlyContacts = await readConsentState(call({ dpdp_icp_reply_contacts: { "RR-1": "a@fixture.test" } }), "o")
  expect([onlyContacts.available, onlyContacts.contacts["RR-1"]]).toEqual([false, "a@fixture.test"])
  const onlyRequests = await readConsentState(call({ dpdp_consent_campaigns: { isOwner: true, campaigns: [] } }), "o")
  expect([onlyRequests.available, onlyRequests.isOwner, Object.keys(onlyRequests.contacts).length]).toEqual([true, true, 0])
})

test("an empty answer is nothing to show, not a crash", async () => {
  const st = await readConsentState(call({ dpdp_consent_campaigns: null, dpdp_icp_reply_contacts: null }), "o")
  expect([st.available, Object.keys(st.contacts).length]).toEqual([false, 0])
})
