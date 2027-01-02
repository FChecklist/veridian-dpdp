// Project DPDP, step 11.4 (31 Dec 2026): one mobile number is a country code and a number, stored as one line "+91 9876543210".
// The database accepts digits, spaces, + ( ) and -, at most 20 characters (drizzle/0735); the lengths here fit that.

export const DIAL_CODES: Array<[string, string]> = [
  ["IN", "91"], ["US", "1"], ["GB", "44"], ["AE", "971"], ["AU", "61"], ["BD", "880"], ["BH", "973"], ["CA", "1"], ["CH", "41"], ["CN", "86"],
  ["DE", "49"], ["ES", "34"], ["FR", "33"], ["HK", "852"], ["ID", "62"], ["IE", "353"], ["IT", "39"], ["JP", "81"], ["KE", "254"], ["KW", "965"],
  ["LK", "94"], ["MY", "60"], ["NG", "234"], ["NL", "31"], ["NP", "977"], ["NZ", "64"], ["OM", "968"], ["PH", "63"], ["PK", "92"], ["QA", "974"],
  ["SA", "966"], ["SE", "46"], ["SG", "65"], ["TH", "66"], ["ZA", "27"],
]

export const DEFAULT_CODE = "91"
/** The database keeps at most 20 characters. */
export const LINE_MAX = 20
/** The number box takes more, so a pasted number with many spaces or brackets is not cut; joinPhone drops them. A line still too long is not refused or shortened: the database leaves it out of the saved profile and saves the rest. */
export const INPUT_MAX = 32

export function codeForCountry(country: string | null | undefined): string {
  return DIAL_CODES.find(([c]) => c === country)?.[1] ?? DEFAULT_CODE
}

/** A saved value back into its two boxes. A number saved without a known code keeps all its characters in the number box. */
export function splitPhone(value: string): { code: string | null; number: string } {
  const v = value.trim()
  if (v.startsWith("+")) {
    const codes = [...new Set(DIAL_CODES.map(([, d]) => d))].sort((a, b) => b.length - a.length)
    const code = codes.find((d) => v.startsWith(`+${d}`))
    if (code) return { code, number: v.slice(code.length + 1).trim() }
  }
  return { code: null, number: v }
}

/** The one line that is saved: empty when no number is typed. A number typed with its own "+" is kept as typed; "no code" keeps it bare. */
export function joinPhone(code: string, number: string): string {
  const n = number.replace(/[^0-9 +()-]/g, "").trim()
  if (!n) return ""
  const line = n.startsWith("+") || !code ? n : `+${code} ${n}`
  if (line.length <= LINE_MAX) return line
  // Too long only because of spaces or brackets: drop them rather than lose a digit.
  const tight = n.replace(/[^0-9+]/g, "")
  return tight.startsWith("+") || !code ? tight : `+${code} ${tight}`
}

/** The two boxes. `chosen` null means nobody has chosen yet, so the visitor's country is shown; "" means no code (a number saved without one). */
export type PhoneBoxes = { chosen: string | null; number: string }

export function openBoxes(saved: string): PhoneBoxes {
  const { code, number } = splitPhone(saved)
  // A number already saved without a code never gets one by itself: the person has to pick it.
  return { chosen: code ?? (number ? "" : null), number }
}

/** A number typed with its own "+" and a code that is not in the list shows no code, because none of the list is what gets saved. */
export const shownCode = (boxes: PhoneBoxes, guess: string): string => (boxes.number.trim().startsWith("+") && !splitPhone(boxes.number).code ? "" : boxes.chosen ?? guess)

/** Typing fixes the code on screen at that moment, so a country answer that arrives later cannot make the list differ from what is saved. */
export function typeNumber(boxes: PhoneBoxes, guess: string, number: string): { boxes: PhoneBoxes; line: string } {
  // The code that stays chosen is kept even while the typed text starts with "+".
  const code = boxes.chosen ?? guess
  return { boxes: { chosen: code, number }, line: joinPhone(code, number) }
}
