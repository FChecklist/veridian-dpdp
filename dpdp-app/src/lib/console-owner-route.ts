// Role-protected route HANDLER SKELETON (P07 builder work, console plan step 9). Project: P07 (DPDP).
// Version: unreleased (set at release by the coordinator). Change ID: CHG-P07-20261213-OWNERROUTE. Date: 2026-12-13.
// Plain English: an owner-only route checks the signed-in person's role ON THE SERVER, not only in the screen.
// Order of checks: flag (OFF = 404, nothing else is read); signed in (no session = 401); role (anything but "owner" = 403).
// Deny by default: when the role lookup returns nothing (for example, the roles table is not wired yet), the answer is 403.
// No database, no mail. The role lookup is injected by the caller.
export const CONSOLE_OWNER_ROUTE_ENABLED = false

export type OwnerRouteResult = { status: 200 | 401 | 403 | 404; body: { message: string } }
export type OwnerRouteInput = {
  enabled?: boolean // tests may pass a value; the shipped constant decides when it is not passed
  session: { address: string } | null
  roleOf: (address: string) => Promise<string | null>
}

export async function handleOwnerRoute(d: OwnerRouteInput): Promise<OwnerRouteResult> {
  const enabled = d.enabled === undefined ? CONSOLE_OWNER_ROUTE_ENABLED : d.enabled
  if (enabled !== true) return { status: 404, body: { message: "" } }
  if (!d.session || typeof d.session.address !== "string" || d.session.address.length === 0) {
    return { status: 401, body: { message: "Sign in first." } }
  }
  let role: string | null = null
  try {
    role = await d.roleOf(d.session.address)
  } catch {
    role = null // a failed lookup is treated as no role: deny by default
  }
  if (role !== "owner") return { status: 403, body: { message: "You do not have access to this page." } }
  return { status: 200, body: { message: "ok" } }
}
