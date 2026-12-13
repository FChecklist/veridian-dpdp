// Sign-in LINK CONSUMER (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINCONSUME. Date: 2026-12-13.
// Plain English: the sign-in page reads the one-time token from the link's FRAGMENT (#token=...), will clear the fragment from the
// address bar at once, and sends the token to the use endpoint in a POST body. The fragment never reaches a server or a log.
// This module is NOT mounted by any page yet: the sign-in page stays behind the route switch (CONSOLE_SIGNIN_ROUTE_ENABLED).
import { LINK_NOT_USABLE_MESSAGE } from "./console-signin-view"

export const USE_ENDPOINT = "/api/console/signin/use"
const PREFIX = "#token="
// A token from the server is 43 URL-safe characters. The check accepts 20 to 128 so a future length change is not a breaking one; anything else is refused before any request is made.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,128}$/

/** Reads the token from a "#token=..." fragment, or returns null when there is none or it is malformed. */
export function tokenFromFragment(hash: string): string | null {
  if (typeof hash !== "string" || !hash.startsWith(PREFIX)) return null
  let token: string
  try {
    token = decodeURIComponent(hash.slice(PREFIX.length))
  } catch {
    return null
  }
  return TOKEN_SHAPE.test(token) ? token : null
}

export type ConsumeOutcome = { message: string; accepted: boolean }

/**
 * Takes the token out of the fragment, clears the fragment first (whatever happens next), then posts the token.
 * Returns null when the page had no token. The message is the one the server sends back (it is neutral and never
 * contains the token or the address).
 */
export async function consumeFromFragment(
  fetchImpl: typeof fetch,
  hash: string,
  clearFragment: () => void,
): Promise<ConsumeOutcome | null> {
  const token = tokenFromFragment(hash)
  if (hash.startsWith(PREFIX)) clearFragment() // the token leaves the address bar even when it is malformed
  if (token === null) return null
  const res = await fetchImpl(USE_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  })
  // A body that is not JSON gives no message: the neutral fallback is used.
  const body = (await res.json().catch(() => null)) as { message?: unknown } | null
  const message = body?.message
  return { message: typeof message === "string" ? message : LINK_NOT_USABLE_MESSAGE, accepted: res.status === 200 }
}

/**
 * Clears the fragment with history.replaceState (SW-6). It replaces the current entry with the same path and query and no
 * fragment, so there is no new history entry and location.hash is never assigned.
 */
export function clearFragmentWithHistory(
  loc: { pathname: string; search: string },
  hist: { replaceState: (data: unknown, title: string, url: string) => void },
): () => void {
  return () => hist.replaceState(null, "", `${loc.pathname}${loc.search}`)
}
