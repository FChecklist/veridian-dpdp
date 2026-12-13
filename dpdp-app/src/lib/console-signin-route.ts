// Console sign-in ROUTE switch (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINROUTE. Date: 2026-12-13.
// Plain English: the ONE on/off switch for the sign-in routes. It is false in the shipped code, so both handlers answer 404 and
// read nothing. The rules themselves are in console-signin-route-core.ts. The Pages Functions under
// dpdp-app/functions/api/console/signin mount these (see _signin-wiring.ts).
// Test seam: makeRouteHandlers takes the switch value. Production uses only the shipped constant (the exported handlers below);
// tests call makeRouteHandlers(true) to check the on-path wiring without changing the shipped constant.
import { consumeLinkCore, requestCore, type RouteDeps, type RouteResult, type RequestDeps, type UseDeps } from "./console-signin-route-core"

// Typed as boolean on purpose: the shipped value is false, and a literal type would make the checks below look unreachable.
export const CONSOLE_SIGNIN_ROUTE_ENABLED: boolean = false

/** Only a boolean true switches the routes on. Any other value (a truthy string, a number, an object) leaves them off. */
export function switchIsOn(value: unknown): boolean {
  return value === true
}

export { SAFE_DEFAULT_MESSAGE, NEUTRAL_REQUEST_MESSAGE, USE_IP_LIMIT } from "./console-signin-route-core"
export type { RouteDeps, RouteResult, GuardOutcome } from "./console-signin-route-core"

const NOT_FOUND: RouteResult = { status: 404, body: {} }

type UseWrapperDeps = Pick<RouteDeps, "now" | "claimUse" | "claimUseAll" | "useLink">

/** Builds the two route handlers for one switch value. While the switch is off, nothing is read and nothing is sent. */
export function makeRouteHandlers(switchValue: unknown): {
  request: (d: RequestDeps, input: { ip: string; body: unknown }) => Promise<RouteResult>
  use: (d: UseWrapperDeps, input: { ip: string; body: unknown }) => Promise<RouteResult>
} {
  const on = switchIsOn(switchValue)
  return {
    request: async (d, input) => (on ? requestCore(d, input) : NOT_FOUND),
    use: async (d, input) => (on ? consumeLinkCore(d as UseDeps, input) : NOT_FOUND),
  }
}

// The shipped handlers: the switch value is the shipped constant, which is false.
const shipped = makeRouteHandlers(CONSOLE_SIGNIN_ROUTE_ENABLED)
export const handleSignInRequest = shipped.request
export const handleSignInUse = shipped.use
