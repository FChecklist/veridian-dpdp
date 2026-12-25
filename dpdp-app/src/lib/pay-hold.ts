// Project: DPDP (P07). Change ID: CHG-DPDP-20261225-003. Date: 2026-12-25.
// Purpose: remember that a payment from this page is not confirmed, so no screen asks the owner to pay again straight after.
//   "declined"    the window reported a failed attempt. Kept until the page is reloaded.
//   "unconfirmed" the window reported success but we could not confirm it. Kept in this tab, even across a reload,
//                 until the account shows a newer confirmed payment.
export type PayHold = { kind: "declined" | "unconfirmed"; message: string; baseline: string }

const memory = new Map<string, PayHold>()
const KEY = (orgId: string) => `dpdp-pay-unconfirmed:${orgId}`

export function readHold(orgId: string): PayHold | null {
  const held = memory.get(orgId)
  if (held) return held
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY(orgId)) ?? "null") as PayHold | null
    return v && typeof v.message === "string" && typeof v.baseline === "string" ? v : null
  } catch { return null }
}

export function writeHold(orgId: string, hold: PayHold): void {
  memory.set(orgId, hold)
  if (hold.kind !== "unconfirmed") return
  try { sessionStorage.setItem(KEY(orgId), JSON.stringify(hold)) } catch { /* no storage: held until the page is reloaded */ }
}

export function clearHold(orgId: string): void {
  memory.delete(orgId)
  try { sessionStorage.removeItem(KEY(orgId)) } catch { /* nothing to clear */ }
}
