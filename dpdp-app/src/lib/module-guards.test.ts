// Consent and data-request guard tests (P07). Tests first: these run in CI with bun test.
import { describe, expect, test } from "bun:test"
import { guardConsent, guardDataRequest, type ConsentInput, type DataRequestInput } from "./module-guards"
import { isPlausibleAddress } from "./console-signin-service"

const NOW = 1_700_000_000_000
function consent(over: Partial<ConsentInput> = {}): ConsentInput {
  return { purpose: "Send me product updates", granted: true, preTicked: false, givenAtMs: NOW - 1000, noticeVersion: "v1", subjectIsChild: false, guardianConsent: false, now: NOW, ...over }
}

describe("consent guard", () => {
  test("a clean, person-given consent is accepted", () => {
    const r = guardConsent(consent())
    expect(r.ok).toBe(true)
  })
  test("a pre-ticked box is refused, whatever else is right", () => {
    expect(guardConsent(consent({ preTicked: true }))).toEqual({ ok: false, reason: "pre_ticked_refused" })
  })
  test("a missing pre-ticked flag is refused (no silent default)", () => {
    expect(guardConsent(consent({ preTicked: undefined })).ok).toBe(false)
  })
  test("granted must be a real boolean; the string 'true' is refused", () => {
    expect(guardConsent(consent({ granted: "true" as never }))).toEqual({ ok: false, reason: "granted_not_boolean" })
  })
  test("a withdrawal (granted false) is accepted as a record", () => {
    expect(guardConsent(consent({ granted: false })).ok).toBe(true)
  })
  test("a consent dated in the future (beyond one minute) is refused", () => {
    expect(guardConsent(consent({ givenAtMs: NOW + 5 * 60_000 })).ok).toBe(false)
  })
  test("a consent dated within one minute of now is allowed (clock skew)", () => {
    expect(guardConsent(consent({ givenAtMs: NOW + 30_000 })).ok).toBe(true)
  })
  test("a non-integer or zero time is refused", () => {
    expect(guardConsent(consent({ givenAtMs: 1.5 as never })).ok).toBe(false)
    expect(guardConsent(consent({ givenAtMs: 0 })).ok).toBe(false)
  })
  test("a child's granted consent without guardian consent is refused", () => {
    expect(guardConsent(consent({ subjectIsChild: true, guardianConsent: false }))).toEqual({ ok: false, reason: "guardian_consent_missing" })
  })
  test("a child's granted consent with guardian consent is accepted", () => {
    expect(guardConsent(consent({ subjectIsChild: true, guardianConsent: true })).ok).toBe(true)
  })
  test("a child's withdrawal needs no guardian consent", () => {
    expect(guardConsent(consent({ subjectIsChild: true, granted: false, guardianConsent: false })).ok).toBe(true)
  })
  test("purpose with a line break or an empty value is refused", () => {
    expect(guardConsent(consent({ purpose: "a\nb" })).ok).toBe(false)
    expect(guardConsent(consent({ purpose: "   " })).ok).toBe(false)
  })
  test("an over-long purpose is refused", () => {
    expect(guardConsent(consent({ purpose: "x".repeat(201) })).ok).toBe(false)
  })
  test("a C1 control, a line separator or a bidi mark in the purpose is refused", () => {
    expect(guardConsent(consent({ purpose: "a\u0085b" })).ok).toBe(false)
    expect(guardConsent(consent({ purpose: "a\u2028b" })).ok).toBe(false)
    expect(guardConsent(consent({ purpose: "a\u202eb" })).ok).toBe(false)
    expect(guardConsent(consent({ purpose: "a\u200eb" })).ok).toBe(false)
    expect(guardConsent(consent({ purpose: "a\ufeffb" })).ok).toBe(false)
  })
  test("the invisible characters U+00AD, U+180E, U+2061 to U+2064 and U+FFF9 to U+FFFB are refused", () => {
    for (const ch of ["\u00ad", "\u180e", "\u2061", "\u2062", "\u2063", "\u2064", "\ufff9", "\ufffa", "\ufffb"]) {
      expect(guardConsent(consent({ purpose: "a" + ch + "b" })).ok).toBe(false)
    }
  })
  test("a line separator or byte-order mark at the edge of the purpose is refused, not silently trimmed", () => {
    expect(guardConsent(consent({ purpose: "\u2028abc" })).ok).toBe(false)
    expect(guardConsent(consent({ purpose: "abc\ufeff" })).ok).toBe(false)
  })
  test("a NaN clock is refused, so the future-date check cannot be switched off", () => {
    expect(guardConsent(consent({ now: Number.NaN })).ok).toBe(false)
  })
  test("refusal reasons are constant and never echo the input", () => {
    // A control character inside the text makes the purpose invalid (a trailing newline would be trimmed away).
    const r = guardConsent(consent({ purpose: "secret-person@example.com\nsecond line" }))
    expect(JSON.stringify(r)).not.toContain("secret-person")
  })
})

function request(over: Partial<DataRequestInput> = {}): DataRequestInput {
  return { kind: "access", requesterAddress: "owner@example.com", details: "Please send me my data.", sessionAddress: "owner@example.com", ...over }
}

describe("data request guard", () => {
  test("a signed-in request of a listed kind is accepted and trimmed", () => {
    const r = guardDataRequest(request({ details: "  hello  " }), isPlausibleAddress)
    expect(r).toEqual({ ok: true, value: { kind: "access", requesterAddress: "owner@example.com", details: "hello" } })
  })
  test("no session is refused", () => {
    expect(guardDataRequest(request({ sessionAddress: undefined }), isPlausibleAddress)).toEqual({ ok: false, reason: "not_signed_in_as_requester" })
  })
  test("a session for another address is refused, even when the request names a valid address", () => {
    expect(guardDataRequest(request({ sessionAddress: "other@example.com" }), isPlausibleAddress)).toEqual({ ok: false, reason: "not_signed_in_as_requester" })
  })
  test("the same address in another letter case or with spaces is the same person, and is stored normalised", () => {
    expect(guardDataRequest(request({ sessionAddress: "  Owner@Example.com " }), isPlausibleAddress)).toEqual({ ok: true, value: { kind: "access", requesterAddress: "owner@example.com", details: "Please send me my data." } })
  })
  test("details with Windows line breaks (CRLF from a form) are accepted", () => {
    expect(guardDataRequest(request({ details: "line one\r\nline two" }), isPlausibleAddress).ok).toBe(true)
  })
  test("a zero-width or bidi mark in the details is refused", () => {
    expect(guardDataRequest(request({ details: "hi\u200bthere" }), isPlausibleAddress).ok).toBe(false)
    expect(guardDataRequest(request({ details: "hi\u200fthere" }), isPlausibleAddress).ok).toBe(false)
  })
  test("a kind outside the closed list is refused", () => {
    expect(guardDataRequest(request({ kind: "delete_everything" }), isPlausibleAddress).ok).toBe(false)
    expect(guardDataRequest(request({ kind: "constructor" }), isPlausibleAddress).ok).toBe(false)
  })
  test("a bad address is refused", () => {
    expect(guardDataRequest(request({ requesterAddress: "not-an-address" }), isPlausibleAddress)).toEqual({ ok: false, reason: "address_invalid" })
  })
  test("details that are too long or not text are refused; empty details are allowed", () => {
    expect(guardDataRequest(request({ details: "x".repeat(2001) }), isPlausibleAddress).ok).toBe(false)
    expect(guardDataRequest(request({ details: 42 }), isPlausibleAddress).ok).toBe(false)
    expect(guardDataRequest(request({ details: undefined }), isPlausibleAddress)).toEqual({ ok: true, value: { kind: "access", requesterAddress: "owner@example.com", details: "" } })
  })
})
