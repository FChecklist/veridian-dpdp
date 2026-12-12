// Console sign-in PAGE model (P07 PR 1). Plain English: this decides what the sign-in page shows.
// The flag is OFF in the shipped code, so the page shows nothing and makes no request. Turning it on is a
// later, gated change (owner or coordinator gate). No route mounts the page yet (see SignInPage.tsx).
// The words come from console-signin-view.ts, so the page and the view-model cannot disagree.
import { signInRequestView, signInUseView } from "./console-signin-view"

export const CONSOLE_SIGNIN_ENABLED = false

export type PagePhase = "request" | "use"
export type PageModel = { visible: boolean; canSubmit: boolean; tone: "info" | "error"; message: string }

/** The request button's label. Kept here, next to the rest of the page's words. */
export const SUBMIT_LABEL = "Send me a sign-in link"

export function signInPageModel(input: {
  enabled?: boolean
  phase: PagePhase
  result: unknown
}): PageModel {
  // Wired to the flag: when no caller passes enabled, the shipped flag decides.
  const enabled = input.enabled === undefined ? CONSOLE_SIGNIN_ENABLED : input.enabled
  if (!enabled) return { visible: false, canSubmit: false, tone: "info", message: "" }
  if (input.result === null || input.result === undefined) {
    // Nothing to show on the use phase without a result (no empty section); the request phase shows the form.
    if (input.phase === "use") return { visible: false, canSubmit: false, tone: "info", message: "" }
    return { visible: true, canSubmit: true, tone: "info", message: "" }
  }
  const r = input.result as { ok?: unknown; reason?: string; address?: unknown }
  const view =
    input.phase === "request"
      ? signInRequestView(r.ok === true ? { ok: true } : { ok: false, reason: typeof r.reason === "string" ? r.reason : "" })
      : signInUseView(r.ok === true && typeof r.address === "string"
          ? { ok: true, address: r.address }
          : { ok: false, reason: typeof r.reason === "string" ? r.reason : "" })
  // A request that failed may be retried when the view says so (canRetry); success never offers a resubmit.
  const canSubmit = input.phase === "request" && view.tone === "error" && "canRetry" in view && view.canRetry === true
  return { visible: true, canSubmit, tone: view.tone, message: view.message }
}
