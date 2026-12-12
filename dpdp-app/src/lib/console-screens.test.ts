// Consent and data-request SCREEN models (P07). Tests first. Wiring tests drive the PR 27 guards from the screens.
import { describe, expect, test } from "bun:test"
import {
  CONSOLE_CONSENT_SCREENS_ENABLED, consentScreenModel, requestScreenModel, placeholder,
  CONSENT_SCREEN_KEYS, REQUEST_SCREEN_KEYS, REQUEST_KIND_KEYS,
} from "./console-screens"

const NOW = 1_700_000_000_000
const goodConsent = { purpose: "[[consent.purpose.label]]", granted: true, preTicked: false, subjectIsChild: false, guardianConsent: false, noticeVersion: "n1" }
const goodRequest = { kind: "access", requesterAddress: "owner@example.com", details: "" }

describe("screens are OFF", () => {
  test("the shipped flag is OFF", () => {
    expect(CONSOLE_CONSENT_SCREENS_ENABLED).toBe(false)
  })
  test("while off, both screens show nothing and store nothing", () => {
    const c = consentScreenModel({ form: goodConsent, now: NOW })
    const r = requestScreenModel({ sessionAddress: "owner@example.com", form: goodRequest })
    for (const m of [c, r]) {
      expect(m.visible).toBe(false)
      expect(m.canSubmit).toBe(false)
      expect(m.record).toBeNull()
      expect(m.request).toBeNull()
    }
  })
})

describe("placeholders", () => {
  test("every visible word is a placeholder key, never plain text", () => {
    expect(placeholder("consent.title")).toBe("[[consent.title]]")
    for (const k of [...CONSENT_SCREEN_KEYS, ...REQUEST_SCREEN_KEYS]) expect(placeholder(k)).toMatch(/^\[\[[a-z.]+\]\]$/)
  })
  test("every request kind has a key", () => {
    expect(Object.keys(REQUEST_KIND_KEYS).sort()).toEqual(["access", "correction", "erasure", "grievance"])
  })
})

describe("consent screen, wired to the PR 27 guard (enabled)", () => {
  test("an empty form shows the form and offers submit", () => {
    const m = consentScreenModel({ enabled: true, form: null, now: NOW })
    expect(m.visible).toBe(true)
    expect(m.canSubmit).toBe(true)
    expect(m.message).toBe("")
  })
  test("a clean, person-given consent is stored as a record and the screen says saved", () => {
    const m = consentScreenModel({ enabled: true, form: goodConsent, now: NOW })
    expect(m.tone).toBe("ok")
    expect(m.message).toBe("[[consent.saved]]")
    expect(m.record).toEqual(expect.objectContaining({ granted: true, givenAtMs: NOW, noticeVersion: "n1" }))
    expect(m.canSubmit).toBe(false)
  })
  test("a pre-ticked box is refused by the guard, shows its key, and stores nothing", () => {
    const m = consentScreenModel({ enabled: true, form: { ...goodConsent, preTicked: true }, now: NOW })
    expect(m.tone).toBe("error")
    expect(m.message).toBe("[[consent.error.pre_ticked_refused]]")
    expect(m.record).toBeNull()
    expect(m.canSubmit).toBe(true)
  })
  test("a child's consent without a guardian is refused with the guardian key", () => {
    const m = consentScreenModel({ enabled: true, form: { ...goodConsent, subjectIsChild: true }, now: NOW })
    expect(m.message).toBe("[[consent.error.guardian_consent_missing]]")
    expect(m.record).toBeNull()
  })
  test("a bad purpose with a control character is refused", () => {
    const m = consentScreenModel({ enabled: true, form: { ...goodConsent, purpose: "bad\nline" }, now: NOW })
    expect(m.message).toBe("[[consent.error.purpose_invalid]]")
  })
})

describe("data-request screen, wired to the PR 27 guard (enabled)", () => {
  test("a signed-in request is stored as a normalised request", () => {
    const m = requestScreenModel({ enabled: true, sessionAddress: "Owner@Example.com", form: goodRequest })
    expect(m.tone).toBe("ok")
    expect(m.request).toEqual({ kind: "access", requesterAddress: "owner@example.com", details: "" })
  })
  test("a request naming another person is refused with its key and stores nothing", () => {
    const m = requestScreenModel({ enabled: true, sessionAddress: "other@example.com", form: goodRequest })
    expect(m.message).toBe("[[request.error.not_signed_in_as_requester]]")
    expect(m.request).toBeNull()
  })
  test("no session is refused", () => {
    const m = requestScreenModel({ enabled: true, sessionAddress: undefined, form: goodRequest })
    expect(m.message).toBe("[[request.error.not_signed_in_as_requester]]")
  })
  test("a kind outside the closed list is refused", () => {
    const m = requestScreenModel({ enabled: true, sessionAddress: "owner@example.com", form: { ...goodRequest, kind: "constructor" } })
    expect(m.message).toBe("[[request.error.kind_invalid]]")
  })
  test("a request whose details carry a hidden character is refused", () => {
    const m = requestScreenModel({ enabled: true, sessionAddress: "owner@example.com", form: { ...goodRequest, details: "a\u200bb" } })
    expect(m.message).toBe("[[request.error.details_invalid]]")
  })
})
