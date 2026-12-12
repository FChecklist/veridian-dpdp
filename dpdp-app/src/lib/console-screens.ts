// Consent and data-request SCREEN models: PUBLIC module (P07 builder work, console plan steps 20-22 and 25-26).
// Project: P07 (DPDP). Version: unreleased (set at release by the coordinator). Change ID: CHG-P07-20261213-SCREENS. Date: 2026-12-13.
// Purpose: the only module the screens and any future route use. The shipped flag below decides; there is no override argument.
// The logic lives in console-screens-core.ts (a test seam). Nothing here is wording: visible words are placeholder keys.
// The screens are OFF: the flag is false, nothing mounts them, and while off they show nothing and store nothing.
import {
  consentModelWhen,
  requestModelWhen,
  type ConsentForm,
  type RequestForm,
  type ScreenModel,
} from "./console-screens-core"

export { placeholder, CONSENT_SCREEN_KEYS, REQUEST_SCREEN_KEYS, REQUEST_KIND_KEYS } from "./console-screens-core"
export type { ConsentForm, RequestForm, ScreenModel } from "./console-screens-core"

export const CONSOLE_CONSENT_SCREENS_ENABLED = false

/** Consent screen: runs the form through the consent guard. Nothing is stored here; the caller decides what to do with a record. */
export function consentScreenModel(input: { form: ConsentForm | null; now: number }): ScreenModel {
  return consentModelWhen(CONSOLE_CONSENT_SCREENS_ENABLED, input)
}

/** Data-request screen: runs the form through the request guard, with the signed-in session address as the identity check. */
export function requestScreenModel(input: { sessionAddress: unknown; form: RequestForm | null }): ScreenModel {
  return requestModelWhen(CONSOLE_CONSENT_SCREENS_ENABLED, input)
}
