// Project: DPDP (P07)   Version: 0.5.0   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
// Purpose: the one place for the reply time the Privacy Notice promises: "We reply within 14 days. We resolve issues
// through mutual discussion within 90 days." The screens work the reply date out from the day a request arrived, so they
// stay right even while the database still holds an older, later date.

export const REPLY_DAYS = 14

/** The last day to reply (YYYY-MM-DD): the day it arrived plus 14 days. Takes a date or a timestamp; whole days in UTC. */
export function replyDueOn(receivedOn: string): string {
  return new Date(Date.parse(`${receivedOn.slice(0, 10)}T00:00:00Z`) + REPLY_DAYS * 86_400_000).toISOString().slice(0, 10)
}

/** True only after the reply day has gone (the 14th day itself is still in time). `today` is YYYY-MM-DD. */
export function replyIsLate(receivedOn: string, today: string): boolean {
  return today > replyDueOn(receivedOn)
}

/** Today's date in India, YYYY-MM-DD. */
export function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10)
}
