// Console sign-in SCREEN states (P07 module 1, screens part). Pure view-model: the screen shows
// the message and the next step; no browser code here. Messages are generic where a specific message
// would reveal whether an address is locked or known (no account oracle).

export type SignInView = { tone: "info" | "error"; message: string; canRetry: boolean }
export type UseView = { tone: "info" | "error"; message: string; signedIn: boolean }

const GENERIC_LOCKED = "We could not send a link right now. Please try again in 15 minutes."
const TOO_MANY = "Too many requests. Please try again later."
const SAFE_DEFAULT = "We could not send a link right now. Please try again later."
const LINK_NOT_USABLE = "This link cannot be used. Ask for a new one."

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
  if (result.ok) {
    return { tone: "info", message: "You are signed in.", signedIn: true }
  }
  if (result.reason === "locked") {
    return { tone: "error", message: GENERIC_LOCKED, signedIn: false }
  }
  // used, expired and unknown links look the same to the person: no hint about which it was.
  return { tone: "error", message: LINK_NOT_USABLE, signedIn: false }
}
