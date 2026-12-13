// Console sign-in SCREEN states (P07 module 1, screens part). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINVIEW. Date: 2026-12-13.
// Plain English: the words the sign-in screens show. Pure view-model: no browser code here. Messages are generic where a
// specific message would reveal whether an address is locked or known (no account oracle).

export type SignInView = { tone: "info" | "error"; message: string; canRetry: boolean }
export type UseView = { tone: "info" | "error"; message: string; accepted: boolean }

const GENERIC_LOCKED = "We could not send a link right now. Please try again in 15 minutes."
const TOO_MANY = "Too many requests. Please try again later."
const SAFE_DEFAULT = "We could not send a link right now. Please try again later."
export const LINK_NOT_USABLE_MESSAGE = "This link cannot be used. Ask for a new one."
const LINK_NOT_USABLE = LINK_NOT_USABLE_MESSAGE
// Shown when a valid link is used. No console session is created in this release, so this must NOT claim that the user is signed in.
const LINK_ACCEPTED = "This link is valid. Console sign-in is not switched on yet."

/** What the sign-in request screen shows for a result of requestSignInLink. */
export function signInRequestView(result: { ok: true } | { ok: false; reason: string }): SignInView {
  if (result.ok) {
    return { tone: "info", message: "Please check your e-mail. The sign-in link works once and lasts 15 minutes.", canRetry: false }
  }
  switch (result.reason) {
    case "invalid_address":
      return { tone: "error", message: "Enter a valid e-mail address.", canRetry: true }
    case "locked":
    case "rate_limited":
      return { tone: "error", message: GENERIC_LOCKED, canRetry: true }
    case "ip_rate_limited":
    case "global_rate_limited":
      return { tone: "error", message: TOO_MANY, canRetry: true }
    default:
      return { tone: "error", message: SAFE_DEFAULT, canRetry: true }
  }
}

/** What the screen shows after a link is used (consumeSignInLink). */
export function signInUseView(result: { ok: true; address: string } | { ok: false; reason: string }): UseView {
  // Strict check: a malformed result must never show the accepted message (audit A).
  if (result?.ok === true && typeof result.address === "string" && result.address.length > 0) {
    return { tone: "info", message: LINK_ACCEPTED, accepted: true }
  }
  // Every unusable link gives the SAME message: used, expired, unknown, locked and any other reason.
  // A locked address must not be shown here either (a token holder should not learn account state).
  return { tone: "error", message: LINK_NOT_USABLE, accepted: false }
}
