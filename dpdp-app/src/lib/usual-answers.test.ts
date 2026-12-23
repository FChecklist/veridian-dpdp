/// <reference types="bun-types" />
// Project: VERIDIAN DPDP (P07, UX row D1)   Version: 0.3.0   Change ID: OD-10   Date: 2026-12-23
// OD-10 (owner option A, 23 Dec 2026): typed record answers become a dropdown of the usual answer plus "Other (write it)",
// and the stored text keeps the same shape. These checks prove: (1) each list is only the example the form already showed,
// (2) the stored words are exactly the words chosen or written, (3) an older record with any other words opens unchanged on "Other",
// (4) the three screens really use the dropdown for these fields, and (5) the fields left for an owner decision are still typed.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { OTHER, OTHER_LABEL, USUAL, choiceOf, storedText } from "./usual-answers"

const root = join(import.meta.dir, "..", "..")
const read = (rel: string) => readFileSync(join(root, rel), "utf8")

describe("OD-10: the usual answers are the form's own examples, nothing new", () => {
  test("each list is word for word the placeholder the typed box showed before", () => {
    expect([...USUAL.whereHeld]).toEqual(["School ERP"])
    expect([...USUAL.holderLabel]).toEqual(["Admissions office"])
    expect([...USUAL.evidenceReference]).toEqual(["Admin office, cabinet 3"])
  })

  test("'Other (write it)' is always there and is never a stored word", () => {
    expect(OTHER_LABEL).toBe("Other (write it)")
    for (const list of Object.values(USUAL)) expect(list as readonly string[]).not.toContain(OTHER)
    expect(storedText(OTHER, "Head office safe")).toBe("Head office safe")
    expect(storedText(OTHER, "")).toBe("")
  })
})

describe("OD-10: the stored text keeps the same shape", () => {
  test("a usual answer is stored as its own words, the same string a person could have typed", () => {
    expect(storedText("School ERP", "")).toBe("School ERP")
    expect(choiceOf(storedText("Admissions office", ""), USUAL.holderLabel)).toBe("Admissions office")
  })

  test("an older record with other words opens on 'Other' and saves back byte for byte", () => {
    for (const old of ["School ERP v2", "Shared drive, folder 'Fees'", "  Principal's office  ", "school erp"]) {
      expect(choiceOf(old, USUAL.whereHeld)).toBe(OTHER)
      expect(storedText(choiceOf(old, USUAL.whereHeld), old)).toBe(old)
    }
  })

  test("nothing stored opens on 'Choose…' and stays empty", () => {
    expect(choiceOf("", USUAL.whereHeld)).toBe("")
    expect(choiceOf(null, USUAL.whereHeld)).toBe("")
    expect(choiceOf(undefined, USUAL.evidenceReference)).toBe("")
    expect(storedText("", "")).toBe("")
  })
})

describe("OD-10: the screens use the dropdown, and the stored keys are unchanged", () => {
  const icp = read("src/components/IcpWeek.tsx")
  const prove = read("src/components/ProvePanel.tsx")
  const widget = read("src/components/ChoiceOrText.tsx")

  test("register: 'Where it is kept' (add and classify) and 'Who looks after it?' are dropdowns with 'Other (write it)'", () => {
    expect(icp).toMatch(/<ChoiceOrText key=\{round\} label="Where it is kept \(optional\)"[^>]*usual=\{USUAL\.whereHeld\}/)
    expect(icp).toMatch(/<ChoiceOrText label="Where it is kept"[^>]*value=\{whereHeld\}[^>]*usual=\{USUAL\.whereHeld\}/)
    expect(icp).toMatch(/<ChoiceOrText label="Who looks after it\? \(a role, not a name\)"[^>]*value=\{holder\}[^>]*usual=\{USUAL\.holderLabel\}/)
    // The old typed boxes are gone.
    expect(icp).not.toContain('placeholder="e.g. School ERP"')
    expect(icp).not.toContain('placeholder="e.g. Admissions office"')
    // The same keys and the same one-line values are sent as before.
    expect(icp).toContain("whereHeld: whereHeld || null, holderLabel: holder || null")
    expect(icp).toContain("...(where.trim() ? { whereHeld: where.trim() } : {})")
  })

  test("prove: 'Where the original is kept' is a dropdown with 'Other (write it)', still sent as the reference", () => {
    expect(prove).toMatch(/<ChoiceOrText key=\{round\} label="Where the original is kept"[^>]*value=\{reference\}[^>]*usual=\{USUAL\.evidenceReference\}/)
    expect(prove).not.toContain('placeholder="e.g. Admin office, cabinet 3"')
    expect(prove).toContain("...(reference.trim() ? { reference: reference.trim() } : {})")
  })

  test("the dropdown offers 'Choose…', the usual answers and 'Other (write it)', and its boxes are finger-sized", () => {
    expect(widget).toContain("<option value=\"\">Choose…</option>")
    expect(widget).toContain("<option value={OTHER}>{OTHER_LABEL}</option>")
    expect(widget).toContain("minHeight: 44")
    expect(widget).toContain("aria-label={label}")
    expect(widget).toContain("aria-label={ownLabel}")
  })

  test("fields left for an owner decision are still typed boxes (not built in this change)", () => {
    expect(icp).toContain('placeholder="e.g. Admission and teaching"')
    expect(icp).toContain('placeholder="e.g. Board, bank"')
    expect(prove).toContain('aria-label="Why withdraw it"')
    expect(prove).toContain('placeholder="How, or why not needed"')
    expect(read("src/components/MyData.tsx")).toContain("<label>Relationship (optional)<input")
  })
})
