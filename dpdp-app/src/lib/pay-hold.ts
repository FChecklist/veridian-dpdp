// Project: DPDP (P07). Change ID: CHG-DPDP-20261225-003. Date: 2026-12-25.
// Purpose: one shared record of a payment from this page that is not yet confirmed, so that EVERY payment panel and
// prompt on screen stops asking the owner to pay at the same moment.
//   "checking"    the window reported success and we are still asking the server. Kept until the page is reloaded.
//   "declined"    the window reported a failed attempt. Kept until the page is reloaded.
//   "unconfirmed" we could not confirm it. Kept in this browser (reloads and new tabs) for 24 hours, so nobody is
//                 stuck for good, or until the account shows a newer confirmed payment.
export type PayHold = { kind: "checking" | "declined" | "unconfirmed"; message: string; baseline: string; at: number }

export const UNCONFIRMED_HOURS = 24
const PREFIX = "dpdp-pay-unconfirmed:"
const memory = new Map<string, PayHold>()
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())
const expired = (h: PayHold) => h.kind === "unconfirmed" && Date.now() - h.at > UNCONFIRMED_HOURS * 3_600_000

/** For React's useSyncExternalStore: told whenever a hold is set or cleared, here or in another tab. */
export function subscribeHold(listener: () => void): () => void {
  listeners.add(listener)
  const fromOtherTab = (e: StorageEvent) => {
    if (e.key !== null && !e.key.startsWith(PREFIX)) return
    for (const [orgId, h] of memory) if (h.kind === "unconfirmed") memory.delete(orgId) // read again from storage
    listener()
  }
  globalThis.addEventListener?.("storage", fromOtherTab)
  return () => { listeners.delete(listener); globalThis.removeEventListener?.("storage", fromOtherTab) }
}

/** Returns the same object until the hold changes (useSyncExternalStore needs that). */
export function readHold(orgId: string): PayHold | null {
  let h = memory.get(orgId) ?? null
  if (!h) {
    try {
      const v = JSON.parse(localStorage.getItem(PREFIX + orgId) ?? "null") as PayHold | null
      if (v && typeof v.message === "string" && typeof v.baseline === "string" && typeof v.at === "number") {
        h = v
        memory.set(orgId, v)
      }
    } catch { return null }
  }
  if (!h || !expired(h)) return h
  memory.delete(orgId)
  try { localStorage.removeItem(PREFIX + orgId) } catch { /* nothing to clear */ }
  return null
}

export function writeHold(orgId: string, hold: Omit<PayHold, "at">): void {
  const h = { ...hold, at: Date.now() }
  memory.set(orgId, h)
  if (h.kind === "unconfirmed") {
    try { localStorage.setItem(PREFIX + orgId, JSON.stringify(h)) } catch { /* no storage: held until the page is reloaded */ }
  }
  changed()
}

export function clearHold(orgId: string): void {
  memory.delete(orgId)
  try { localStorage.removeItem(PREFIX + orgId) } catch { /* nothing to clear */ }
  changed()
}
