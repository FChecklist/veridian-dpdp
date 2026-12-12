// Consent and data-request SCREEN models (P07 builder work, console plan steps 20-22 and 25-26).
// Project: P07 (DPDP). Version: unreleased (set at release by the coordinator). Change ID: CHG-P07-20261213-SCREENS. Date: 2026-12-13.
// Purpose: decide what the consent and request screens show, and drive every submission through the PR 27 guards.
// Plain English: this file holds NO wording. Every visible word is a placeholder key such as [[consent.title]] until the
// owner approves the words (see docs/technical/SCREEN_WORDING_OWNER_ITEMS.md). Nothing here is legal text.
// The screens are OFF: the flag below is false, nothing mounts them, and while off they show nothing and store nothing.
import { guardConsent, guardDataRequest, REQUEST_KINDS, type ConsentRecord, type DataRequest } from "./module-guards"
import { isPlausibleAddress } from "./console-signin-service"

export const CONSOLE_CONSENT_SCREENS_ENABLED = false

/** A visible word that is not approved yet. The screen shows the key itself, so a missing word is obvious. */
export const placeholder = (key: string): string => `[[${key}]]`

export type ScreenModel = {
  visible: boolean
  canSubmit: boolean
  tone: "info" | "ok" | "error"
  message: string
  record: ConsentRecord | null
  request: DataRequest | null
}

const EMPTY: ScreenModel = { visible: false, canSubmit: false, tone: "info", message: "", record: null, request: null }

// Keys for every visible word on the two screens. Listed for the owner in SCREEN_WORDING_OWNER_ITEMS.md.
export const CONSENT_SCREEN_KEYS = [
  "consent.title", "consent.purpose.label", "consent.granted.label", "consent.child.label", "consent.guardian.label",
  "consent.submit", "consent.saved",
] as const
export const REQUEST_SCREEN_KEYS = [
  "request.title", "request.kind.label", "request.address.label", "request.details.label", "request.submit",
  "request.saved",
  "request.kind.access", "request.kind.correction", "request.kind.erasure", "request.kind.grievance",
] as const

// Each refusal reason from the guards has its own key (listed in SCREEN_WORDING_OWNER_ITEMS.md).
const CONSENT_REASON_KEY = (reason: string): string => `consent.error.${reason}`
const REQUEST_REASON_KEY = (reason: string): string => `request.error.${reason}`

export type ConsentForm = {
  purpose: string
  granted: boolean
  preTicked: boolean // the screen always sends false; true means a default was ticked, which is refused
  subjectIsChild: boolean
  guardianConsent: boolean
  noticeVersion: string // from the published notice (not built yet); passed in by the caller
}

/** Consent screen: runs the form through guardConsent. Nothing is stored here; the caller decides what to do with a record.
 *  The shipped flag decides. There is no override argument: a caller cannot switch the screen on. */
export function consentScreenModel(input: { form: ConsentForm | null; now: number }): ScreenModel {
  return consentModelWhen(CONSOLE_CONSENT_SCREENS_ENABLED, input)
}

/** TESTS ONLY. Runs the consent model with an explicit flag value so the enabled behaviour can be tested while the shipped flag is OFF.
 *  Never call this from a route, page or component. */
export function consentModelWhen(enabled: boolean, input: { form: ConsentForm | null; now: number }): ScreenModel {
  if (enabled !== true) return EMPTY
  if (input.form === null) return { ...EMPTY, visible: true, canSubmit: true }
  const f = input.form
  const r = guardConsent({
    purpose: f.purpose,
    granted: f.granted,
    preTicked: f.preTicked,
    givenAtMs: input.now,
    noticeVersion: f.noticeVersion,
    subjectIsChild: f.subjectIsChild,
    guardianConsent: f.guardianConsent,
    now: input.now,
  })
  if (!r.ok) return { ...EMPTY, visible: true, canSubmit: true, tone: "error", message: placeholder(CONSENT_REASON_KEY(r.reason)) }
  return { ...EMPTY, visible: true, canSubmit: false, tone: "ok", message: placeholder("consent.saved"), record: r.value }
}

export type RequestForm = { kind: string; requesterAddress: string; details: string }

/** Data-request screen: runs the form through guardDataRequest, with the signed-in session address as the identity check. */
export function requestScreenModel(input: { sessionAddress: unknown; form: RequestForm | null }): ScreenModel {
  return requestModelWhen(CONSOLE_CONSENT_SCREENS_ENABLED, input)
}

/** TESTS ONLY. Same as consentModelWhen, for the data-request screen. Never call from a route, page or component. */
export function requestModelWhen(enabled: boolean, input: { sessionAddress: unknown; form: RequestForm | null }): ScreenModel {
  if (enabled !== true) return EMPTY
  if (input.form === null) return { ...EMPTY, visible: true, canSubmit: true }
  const r = guardDataRequest(
    { kind: input.form.kind, requesterAddress: input.form.requesterAddress, details: input.form.details, sessionAddress: input.sessionAddress },
    isPlausibleAddress,
  )
  if (!r.ok) return { ...EMPTY, visible: true, canSubmit: true, tone: "error", message: placeholder(REQUEST_REASON_KEY(r.reason)) }
  return { ...EMPTY, visible: true, canSubmit: false, tone: "ok", message: placeholder("request.saved"), request: r.value }
}

export const REQUEST_KIND_KEYS: Record<string, string> = Object.fromEntries(REQUEST_KINDS.map((k) => [k, `request.kind.${k}`]))
