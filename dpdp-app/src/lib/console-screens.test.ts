// Consent and data-request SCREEN models (P07). Tests first. Wiring tests drive the PR 27 guards from the screens.
import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { consentModelWhen, requestModelWhen } from "./console-screens-core"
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
  test("the flag decides: the public models show nothing, whatever the input", () => {
    const c = consentScreenModel({ form: { ...goodConsent, preTicked: true }, now: NOW })
    const r = requestScreenModel({ sessionAddress: "owner@example.com", form: goodRequest })
    expect(c.visible).toBe(false)
    expect(r.visible).toBe(false)
  })
  test("the public models take no enabled argument (an override is not possible)", () => {
    expect(consentScreenModel.length).toBe(1)
    expect(requestScreenModel.length).toBe(1)
  })
  test("the same input shows the form when the flag is passed as ON, and nothing when OFF", () => {
    expect(consentModelWhen(true, { form: null, now: NOW }).visible).toBe(true)
    expect(consentModelWhen(false, { form: null, now: NOW }).visible).toBe(false)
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
    const m = consentModelWhen(true, { form: null, now: NOW })
    expect(m.visible).toBe(true)
    expect(m.canSubmit).toBe(true)
    expect(m.message).toBe("")
  })
  test("a clean, person-given consent is stored as a record and the screen says saved", () => {
    const m = consentModelWhen(true, { form: goodConsent, now: NOW })
    expect(m.tone).toBe("ok")
    expect(m.message).toBe("[[consent.saved]]")
    expect(m.record).toEqual(expect.objectContaining({ granted: true, givenAtMs: NOW, noticeVersion: "n1" }))
    expect(m.canSubmit).toBe(false)
  })
  test("a pre-ticked box is refused by the guard, shows its key, and stores nothing", () => {
    const m = consentModelWhen(true, { form: { ...goodConsent, preTicked: true }, now: NOW })
    expect(m.tone).toBe("error")
    expect(m.message).toBe("[[consent.error.pre_ticked_refused]]")
    expect(m.record).toBeNull()
    expect(m.canSubmit).toBe(true)
  })
  test("a child's consent without a guardian is refused with the guardian key", () => {
    const m = consentModelWhen(true, { form: { ...goodConsent, subjectIsChild: true }, now: NOW })
    expect(m.message).toBe("[[consent.error.guardian_consent_missing]]")
    expect(m.record).toBeNull()
  })
  test("a bad purpose with a control character is refused", () => {
    const m = consentModelWhen(true, { form: { ...goodConsent, purpose: "bad\nline" }, now: NOW })
    expect(m.message).toBe("[[consent.error.purpose_invalid]]")
  })
})

describe("data-request screen, wired to the PR 27 guard (enabled)", () => {
  test("a signed-in request is stored as a normalised request", () => {
    const m = requestModelWhen(true, { sessionAddress: "Owner@Example.com", form: goodRequest })
    expect(m.tone).toBe("ok")
    expect(m.request).toEqual({ kind: "access", requesterAddress: "owner@example.com", details: "" })
  })
  test("a request naming another person is refused with its key and stores nothing", () => {
    const m = requestModelWhen(true, { sessionAddress: "other@example.com", form: goodRequest })
    expect(m.message).toBe("[[request.error.not_signed_in_as_requester]]")
    expect(m.request).toBeNull()
  })
  test("no session is refused", () => {
    const m = requestModelWhen(true, { sessionAddress: undefined, form: goodRequest })
    expect(m.message).toBe("[[request.error.not_signed_in_as_requester]]")
  })
  test("a kind outside the closed list is refused", () => {
    const m = requestModelWhen(true, { sessionAddress: "owner@example.com", form: { ...goodRequest, kind: "constructor" } })
    expect(m.message).toBe("[[request.error.kind_invalid]]")
  })
  test("a request whose details carry a hidden character is refused", () => {
    const m = requestModelWhen(true, { sessionAddress: "owner@example.com", form: { ...goodRequest, details: "a\u200bb" } })
    expect(m.message).toBe("[[request.error.details_invalid]]")
  })
})

describe("test seam boundary", () => {
  test("only the test files and the core/public modules may name console-screens-core", () => {
    const roots = [join(import.meta.dir, ".."), join(import.meta.dir, "..", "..", "functions")]
    const files: string[] = []
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        if (n === "node_modules") continue
        const p = join(d, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|tsx|mjs)$/.test(n)) files.push(p)
      }
    }
    roots.forEach(walk)
    const users = files.filter((f) => readFileSync(f, "utf8").includes("console-screens-core"))
    const allowed = ["console-screens.ts", "console-screens-core.ts", "console-screens.test.ts"]
    expect(users.filter((f) => !allowed.some((a) => f.endsWith(a)))).toEqual([])
  })
})
