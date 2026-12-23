// Project: VERIDIAN DPDP (P07, UX row D1)   Version: 0.3.0   Change ID: OD-10   Date: 2026-12-23
// Purpose: the "usual answers" behind the record fields that used to be typed (owner decision OD-10, option A, 23 Dec 2026).
//
// Why this exists: the owner's UX rule R2 asks for a choice wherever a choice will do. But these are the firm's own records under the DPDP Act,
// so the words that are stored must stay the firm's own words. Each list below is ONLY the example the form already showed as its placeholder:
// nothing here is a new legal category, and every list ends with "Other (write it)" so the firm can always write its own words.
// The stored value is still one plain string, exactly as before: older records with any other words still load (they open as "Other", prefilled).
// Fields whose usual answers would need a legal call, or that showed no example to draw a list from, stay typed until the owner decides.

/** The value the dropdown uses for "Other (write it)". It is never stored: the written words are. */
export const OTHER = "__other__"
export const OTHER_LABEL = "Other (write it)"

/** One list per field, taken word for word from the placeholder each form showed before OD-10. */
export const USUAL = {
  /** Register, "Where it is kept" (was placeholder "e.g. School ERP"). */
  whereHeld: ["School ERP"],
  /** Register, "Who looks after it? (a role, not a name)" (was placeholder "e.g. Admissions office"). */
  holderLabel: ["Admissions office"],
  /** Prove, "Where the original is kept" (was placeholder "e.g. Admin office, cabinet 3"). */
  evidenceReference: ["Admin office, cabinet 3"],
} as const satisfies Record<string, readonly string[]>

/** Which dropdown entry a stored text opens on: "" when nothing is stored, the usual answer when it is one, otherwise "Other (write it)". */
export function choiceOf(stored: string | null | undefined, usual: readonly string[]): string {
  const v = stored ?? ""
  if (v === "") return ""
  return usual.includes(v) ? v : OTHER
}

/** The words to store for a dropdown entry and the written box: a usual answer is stored as its own words, "Other" stores what was written. */
export function storedText(choice: string, written: string): string {
  return choice === OTHER ? written : choice
}
