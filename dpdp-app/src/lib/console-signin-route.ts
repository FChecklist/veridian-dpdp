// Console sign-in ROUTE handler (P07). Plain English: turns an incoming request into a status and a body.
// ONE switch: CONSOLE_SIGNIN_ROUTE_ENABLED below. It is false in the shipped code, so both handlers answer 404 and read nothing.
// The Pages Functions under dpdp-app/functions/api/console/signin mount them (see _signin-wiring.ts).
// Rules applied, in order: flag; address format; per-network and service-wide limits (ONE atomic claim); registered recipients only.
// Responses never contain a token, a raw address or a reason string. A registered and an unregistered
// address get the SAME success body, so the response does not reveal who is registered.
import { isAuthorisedRecipient } from "./console-guards"
import { isPlausibleAddress } from "./console-signin-service"
import { signInRequestView, signInUseView } from "./console-signin-view"

export const CONSOLE_SIGNIN_ROUTE_ENABLED = false

export const SAFE_DEFAULT_MESSAGE = "We could not send a link right now. Please try again later."
export const NEUTRAL_REQUEST_MESSAGE = "If this address can sign in, we have sent a sign-in link. Check your e-mail. The link works once and lasts 15 minutes."

export type RouteResult = { status: number; body: { message?: string } }
export type GuardOutcome = { ok: true } | { ok: false; reason: string }
export type RouteDeps = {
  now: () => number
  registered: ReadonlySet<string>
  /**
   * The per-network and service-wide limits, checked AND recorded in one atomic step (the live store does this in one
   * transaction under advisory locks). Recording happens only when both limits pass. A failure is answered as 503.
   */
  claimGuard: (ip: string, atMs: number) => Promise<GuardOutcome>
  /** Sends the link through the service (requestSignInLink). Only called for registered recipients. */
  requestLink: (address: string) => Promise<{ ok: true } | { ok: false; reason: string }>
  /**
   * Keeps a background task alive after the answer is sent (on Workers: ctx.waitUntil). The mounting code MUST pass it.
   * The Pages Function adds it per request. If it is ever absent, the send is awaited: slower, but no send is dropped.
   */
  background?: (task: Promise<unknown>) => void
  /** Uses a link through the service (consumeSignInLink). */
  useLink: (token: string) => Promise<{ ok: true; address: string } | { ok: false; reason: string }>
}

const NOT_FOUND: RouteResult = { status: 404, body: {} }

/** TEST SEAM: the same handler with the flag passed in. Production code calls handleSignInRequest (the shipped flag decides). */
export async function handleSignInRequestWhen(enabled: boolean, d: RouteDeps, input: { ip: string; body: unknown }): Promise<RouteResult> {
  if (enabled !== true) return NOT_FOUND
  if (input === null || input === undefined) return { status: 400, body: {} }
  const address = (input.body as { address?: unknown } | null | undefined)?.address
  if (!isPlausibleAddress(address)) {
    return { status: 400, body: { message: signInRequestView({ ok: false, reason: "invalid_address" }).message } }
  }
  const now = d.now()
  let outcome: GuardOutcome
  try {
    outcome = await d.claimGuard(input.ip, now)
  } catch {
    // A store failure happens before the recipient check, so it is the same for every address.
    return { status: 503, body: { message: SAFE_DEFAULT_MESSAGE } }
  }
  if (!outcome.ok) return { status: 429, body: { message: signInRequestView({ ok: false, reason: outcome.reason }).message } }

  // Every outcome after the recipient check returns the SAME neutral body: registered, unregistered,
  // locked, rate-limited and a failed send. Nothing about the recipient or the lock is revealed here.
  if (isAuthorisedRecipient(address, d.registered)) {
    // The answer must not wait for mail, or the timing would reveal who is registered. The send goes to the host's
    // background hook and is never left running unowned. Sync throws are caught by the Promise.resolve wrapper.
    const task = Promise.resolve()
      .then(() => d.requestLink(address))
      .then(
        (r) => {
          // The service has already written the audit line. Here we log only a constant text: never an address or a token.
          if (!r.ok && r.reason === "send_failed") console.error("console-signin: sign-in link send failed (see audit log)")
        },
        // A rejection here is NOT a refused send. It is a store or database error raised before the send
        // (for example in the rate-limit step), so it gets its own constant text. It must never read as a send failure.
        () => console.error("console-signin: sign-in link request errored before a send was confirmed"),
      )
    if (d.background) d.background(task)
    else await task
  }
  return { status: 200, body: { message: NEUTRAL_REQUEST_MESSAGE } }
}

export async function handleSignInRequest(d: RouteDeps, input: { ip: string; body: unknown }): Promise<RouteResult> {
  return handleSignInRequestWhen(CONSOLE_SIGNIN_ROUTE_ENABLED, d, input)
}

/** TEST SEAM: the use handler with the flag passed in. */
export async function handleSignInUseWhen(enabled: boolean, d: Pick<RouteDeps, "useLink">, input: { body: unknown }): Promise<RouteResult> {
  if (enabled !== true) return NOT_FOUND
  const token = (input?.body as { token?: unknown } | null | undefined)?.token
  if (typeof token !== "string" || token.length === 0) {
    return { status: 400, body: { message: signInUseView({ ok: false, reason: "unknown" }).message } }
  }
  let result: { ok: true; address: string } | { ok: false; reason: string }
  try {
    result = await d.useLink(token)
  } catch {
    // A failed lookup gives the same neutral message as an unusable link.
    return { status: 400, body: { message: signInUseView({ ok: false, reason: "unknown" }).message } }
  }
  const view = signInUseView(result?.ok === true ? { ok: true, address: result.address } : { ok: false, reason: result?.reason ?? "unknown" })
  // Success returns the view's message only; the address is never echoed back.
  return { status: view.signedIn ? 200 : 400, body: { message: view.message } }
}

export async function handleSignInUse(d: Pick<RouteDeps, "useLink">, input: { body: unknown }): Promise<RouteResult> {
  return handleSignInUseWhen(CONSOLE_SIGNIN_ROUTE_ENABLED, d, input)
}
