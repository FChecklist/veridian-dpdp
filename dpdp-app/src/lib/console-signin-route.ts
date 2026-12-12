// Console sign-in ROUTE handler (P07 PR 2). Plain English: turns an incoming request into a status and a body.
// Flag OFF in shipped code: both handlers answer 404 and do nothing. No route mounts them yet.
// Rules applied, in order: flag; address format; per-network and service-wide limits; registered recipients only.
// Responses never contain a token, a raw address or a reason string. A registered and an unregistered
// address get the SAME success body, so the response does not reveal who is registered.
import { checkGlobalRequest, checkIpRequest, isAuthorisedRecipient } from "./console-guards"
import { isPlausibleAddress } from "./console-signin-service"
import { signInRequestView, signInUseView } from "./console-signin-view"

export const CONSOLE_SIGNIN_ROUTE_ENABLED = false

export const SAFE_DEFAULT_MESSAGE = "We could not send a link right now. Please try again later."
export const NEUTRAL_REQUEST_MESSAGE = "If this address can sign in, we have sent a sign-in link. Check your e-mail. The link works once and lasts 15 minutes."

export type RouteResult = { status: number; body: { message?: string } }
export type RouteDeps = {
  /** Optional. When not passed, the shipped constant (OFF) decides. */
  enabled?: boolean
  now: () => number
  registered: ReadonlySet<string>
  ipRequestTimes: (ip: string) => Promise<number[]>
  allRequestTimes: () => Promise<number[]>
  recordRequest: (ip: string, at: number) => Promise<void>
  /** Sends the link through the service (requestSignInLink). Only called for registered recipients. */
  requestLink: (address: string) => Promise<{ ok: true } | { ok: false; reason: string }>
  /** Uses a link through the service (consumeSignInLink). */
  useLink: (token: string) => Promise<{ ok: true; address: string } | { ok: false; reason: string }>
}

const NOT_FOUND: RouteResult = { status: 404, body: {} }

export async function handleSignInRequest(d: RouteDeps, input: { ip: string; body: unknown }): Promise<RouteResult> {
  const enabled = d.enabled === undefined ? CONSOLE_SIGNIN_ROUTE_ENABLED : d.enabled
  if (enabled !== true) return NOT_FOUND
  if (input === null || input === undefined) return { status: 400, body: {} }
  const address = (input.body as { address?: unknown } | null | undefined)?.address
  if (!isPlausibleAddress(address)) {
    return { status: 400, body: { message: signInRequestView({ ok: false, reason: "invalid_address" }).message } }
  }
  const now = d.now()
  try {
    const ip = checkIpRequest(await d.ipRequestTimes(input.ip), now)
    if (!ip.ok) return { status: 429, body: { message: signInRequestView({ ok: false, reason: ip.reason }).message } }
    const all = checkGlobalRequest(await d.allRequestTimes(), now)
    if (!all.ok) return { status: 429, body: { message: signInRequestView({ ok: false, reason: all.reason }).message } }
    await d.recordRequest(input.ip, now)
  } catch {
    // A store failure happens before the recipient check, so it is the same for every address.
    return { status: 503, body: { message: SAFE_DEFAULT_MESSAGE } }
  }

  // Every outcome after the recipient check returns the SAME neutral body: registered, unregistered,
  // locked, rate-limited and a failed send. Nothing about the recipient or the lock is revealed here.
  if (isAuthorisedRecipient(address, d.registered)) {
    // Started but NOT awaited: the answer must not wait for mail, or the timing would reveal who is registered.
    // A failed send still answers neutrally; the failure is the service's to log.
    void Promise.resolve().then(() => d.requestLink(address)).catch(() => undefined)
  }
  return { status: 200, body: { message: NEUTRAL_REQUEST_MESSAGE } }
}

export async function handleSignInUse(d: RouteDeps, input: { body: unknown }): Promise<RouteResult> {
  const enabled = d.enabled === undefined ? CONSOLE_SIGNIN_ROUTE_ENABLED : d.enabled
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
