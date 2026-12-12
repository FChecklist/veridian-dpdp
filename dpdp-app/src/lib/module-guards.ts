// Consent and data-request GUARDS (P07 builder work, console plan steps 20-22 and 25-26).
// Project: P07 (DPDP). Version: unreleased (set at release by the coordinator). Change ID: CHG-P07-20261213-GUARDS. Date: 2026-12-13.
// Purpose: pure rules that refuse a badly formed consent record or data request before anything is stored (steps 20-22 and 25-26).
// Plain English: these pure functions decide whether a consent record or a data request is well formed, BEFORE anything
// is stored. They touch no database, no mail and no screen. The consent and request screens (not built yet) will call
// them, and so will the server. Nothing here is legal text: the purposes, the deadlines and the wording are owner decisions
// and are NOT set here.
//
// Rules in this file:
//  - Types are checked strictly: a string "true" is not a yes, and a number is not a date.
//  - A pre-ticked box is refused. Consent must be an act by the person, not a default.
//  - A child's consent needs a guardian's consent recorded with it.
//  - Every refusal is a constant reason string. Nothing echoes the input back (no personal data in errors).

import { normaliseAddress } from "./console-auth"

export type GuardResult<T> = { ok: true; value: T } | { ok: false; reason: string }

export const MAX_PURPOSE_LENGTH = 200
export const MAX_DETAILS_LENGTH = 2000
export const MAX_NOTICE_VERSION_LENGTH = 50

export type ConsentInput = {
  purpose: unknown
  granted: unknown // must be the boolean true or false
  preTicked: unknown // true means the box was ticked by the product, not by the person: always refused
  givenAtMs: unknown // a whole number of milliseconds
  noticeVersion: unknown
  subjectIsChild: unknown // boolean
  guardianConsent: unknown // boolean; required (true) when the subject is a child and consent is granted
  now: number
}

export type ConsentRecord = {
  purpose: string
  granted: boolean
  givenAtMs: number
  noticeVersion: string
  subjectIsChild: boolean
  guardianConsent: boolean
}

// Plain English: characters that can hide or reorder text on screen or in a log: C0 and C1 controls, DEL,
// the line and paragraph separators, and the bidirectional override and isolate marks. Refused in every text field.
function hasUnsafeChar(t: string): boolean {
  for (const c of Array.from(t)) {
    const n = c.charCodeAt(0)
    if (n < 32 || (n >= 127 && n <= 159)) return true
    if (n === 0x2028 || n === 0x2029) return true
    if ((n >= 0x202a && n <= 0x202e) || (n >= 0x2066 && n <= 0x2069)) return true
    // Left-to-right and right-to-left marks, Arabic letter mark, zero-width characters, word joiner and byte-order mark.
    if ((n >= 0x200b && n <= 0x200f) || n === 0x061c || n === 0x2060 || n === 0xfeff) return true
    // Soft hyphen, Mongolian vowel separator, invisible operators and the half-width/full-width interlinear marks.
    if (n === 0x00ad || n === 0x180e || (n >= 0x2061 && n <= 0x2064) || (n >= 0xfff9 && n <= 0xfffb)) return true
  }
  return false
}

// Plain English: a clean text field: a string, trimmed, not empty, no control characters, at most max characters.
function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  // Checked BEFORE trimming: trim() would silently remove a leading or trailing line separator or byte-order mark.
  if (hasUnsafeChar(v)) return null
  const t = v.trim()
  if (t.length === 0 || t.length > max) return null
  // Control characters (line breaks, tabs, NUL and others) are refused in single-line fields.
  return t
}

export function guardConsent(i: ConsentInput): GuardResult<ConsentRecord> {
  // Without a real clock the future-date check would be switched off, so a bad clock is refused.
  if (typeof i.now !== "number" || !Number.isFinite(i.now)) return { ok: false, reason: "clock_invalid" }
  if (i.preTicked === true) return { ok: false, reason: "pre_ticked_refused" }
  if (i.preTicked !== false) return { ok: false, reason: "pre_ticked_flag_missing" }
  const purpose = cleanText(i.purpose, MAX_PURPOSE_LENGTH)
  if (purpose === null) return { ok: false, reason: "purpose_invalid" }
  if (typeof i.granted !== "boolean") return { ok: false, reason: "granted_not_boolean" }
  if (typeof i.givenAtMs !== "number" || !Number.isInteger(i.givenAtMs) || i.givenAtMs <= 0) return { ok: false, reason: "given_at_invalid" }
  // A consent cannot be recorded as given in the future (clock skew of up to one minute is allowed).
  if (i.givenAtMs > i.now + 60_000) return { ok: false, reason: "given_at_in_future" }
  const noticeVersion = cleanText(i.noticeVersion, MAX_NOTICE_VERSION_LENGTH)
  if (noticeVersion === null) return { ok: false, reason: "notice_version_invalid" }
  if (typeof i.subjectIsChild !== "boolean") return { ok: false, reason: "child_flag_not_boolean" }
  if (typeof i.guardianConsent !== "boolean") return { ok: false, reason: "guardian_flag_not_boolean" }
  // A child's consent is only valid with a guardian's consent recorded with it.
  if (i.subjectIsChild && i.granted && !i.guardianConsent) return { ok: false, reason: "guardian_consent_missing" }
  return {
    ok: true,
    value: {
      purpose,
      granted: i.granted,
      givenAtMs: i.givenAtMs,
      noticeVersion,
      subjectIsChild: i.subjectIsChild,
      guardianConsent: i.guardianConsent,
    },
  }
}

// Data requests: the request kinds are a closed list. The list itself is a product decision: it follows the rights the
// owner publishes. A kind not on this list is refused.
export const REQUEST_KINDS = ["access", "correction", "erasure", "grievance"] as const
export type RequestKind = (typeof REQUEST_KINDS)[number]

export type DataRequestInput = {
  kind: unknown
  requesterAddress: unknown
  details: unknown
  // The address of the signed-in session. The guard compares it with requesterAddress, so a request cannot name someone else.
  sessionAddress: unknown
}

export type DataRequest = { kind: RequestKind; requesterAddress: string; details: string }

export function guardDataRequest(i: DataRequestInput, isPlausibleAddress: (a: unknown) => a is string): GuardResult<DataRequest> {
  // Both addresses are normalised first (trim, lower case), then checked. So "  Owner@Example.com " and "owner@example.com" are the same person.
  // No session, or a session for another address, is refused.
  const session = typeof i.sessionAddress === "string" ? normaliseAddress(i.sessionAddress) : null
  if (session === null || !isPlausibleAddress(session)) return { ok: false, reason: "not_signed_in_as_requester" }
  if (typeof i.requesterAddress !== "string") return { ok: false, reason: "address_invalid" }
  const requester = normaliseAddress(i.requesterAddress)
  if (!isPlausibleAddress(requester)) return { ok: false, reason: "address_invalid" }
  if (session !== requester) return { ok: false, reason: "not_signed_in_as_requester" }
  // The kind must be on the closed list. Anything else (including names such as "constructor") is refused.
  if (typeof i.kind !== "string" || !(REQUEST_KINDS as readonly string[]).includes(i.kind)) return { ok: false, reason: "kind_invalid" }
  // Details are optional text, but when present they must be clean and short.
  let details = ""
  if (i.details !== undefined && i.details !== null) {
    if (typeof i.details !== "string" || i.details.length > MAX_DETAILS_LENGTH) return { ok: false, reason: "details_invalid" }
    // Details may have line breaks, but no other control or hidden characters.
    if (hasUnsafeChar(i.details.replace(/\r?\n/g, " "))) return { ok: false, reason: "details_invalid" }
    details = i.details.trim()
  }
  return { ok: true, value: { kind: i.kind as RequestKind, requesterAddress: requester, details } }
}
