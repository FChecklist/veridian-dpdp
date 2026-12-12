// Consent and data-request GUARDS (P07 builder work, console plan steps 20-22 and 25-26). Project P07, unreleased.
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

// Plain English: a clean text field: a string, trimmed, not empty, no control characters, at most max characters.
function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  const t = v.trim()
  if (t.length === 0 || t.length > max) return null
  // Control characters (line breaks, tabs, NUL and others) are refused in single-line fields.
  const hasControl = Array.from(t).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  if (hasControl) return null
  return t
}

export function guardConsent(i: ConsentInput): GuardResult<ConsentRecord> {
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
  // Identity: the requester must be signed in as the same address. Checked by the caller; passed here as a boolean.
  signedInAsRequester: unknown
}

export type DataRequest = { kind: RequestKind; requesterAddress: string; details: string }

export function guardDataRequest(i: DataRequestInput, isPlausibleAddress: (a: unknown) => a is string): GuardResult<DataRequest> {
  if (i.signedInAsRequester !== true) return { ok: false, reason: "not_signed_in_as_requester" }
  if (typeof i.kind !== "string" || !(REQUEST_KINDS as readonly string[]).includes(i.kind)) return { ok: false, reason: "kind_invalid" }
  if (!isPlausibleAddress(i.requesterAddress)) return { ok: false, reason: "address_invalid" }
  // Details are optional text, but when present they must be clean and short.
  let details = ""
  if (i.details !== undefined && i.details !== null) {
    if (typeof i.details !== "string" || i.details.length > MAX_DETAILS_LENGTH) return { ok: false, reason: "details_invalid" }
    details = i.details.trim()
  }
  return { ok: true, value: { kind: i.kind as RequestKind, requesterAddress: i.requesterAddress, details } }
}
