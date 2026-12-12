// Console sign-in PAGE model (P07 PR 1). Plain English: this decides what the sign-in page shows.
// The flag is OFF in the shipped code, so the page shows nothing and makes no request. Turning it on is a
// later, gated change (owner or coordinator gate). No route mounts the page yet (see SignInPage.tsx).
// The words come from console-signin-view.ts, so the page and the view-model cannot disagree.
import { signInRequestView, signInUseView } from "./console-signin-view"

export const CONSOLE_SIGNIN_ENABLED = false

export type PagePhase = "request" | "use"
export type PageModel = { visible: boolean; canSubmit: boolean; tone: "info" | "error"; message: string }

export function signInPageModel(input: {
  enabled: boolean
  phase: PagePhase
  result: unknown
}): PageModel {
  if (!input.enabled) return { visible: false, canSubmit: false, tone: "info", message: "" }
  if (input.result === null || input.result === undefined) {
    return { visible: true, canSubmit: input.phase === "request", tone: "info", message: "" }
  }
  const r = input.result as { ok?: unknown; reason?: string; address?: unknown }
  const view =
    input.phase === "request"
      ? signInRequestView(r.ok === true ? { ok: true } : { ok: false, reason: typeof r.reason === "string" ? r.reason : "" })
      : signInUseView(r.ok === true && typeof r.address === "string"
          ? { ok: true, address: r.address }
          : { ok: false, reason: typeof r.reason === "string" ? r.reason : "" })
  return { visible: true, canSubmit: false, tone: view.tone, message: view.message }
}
