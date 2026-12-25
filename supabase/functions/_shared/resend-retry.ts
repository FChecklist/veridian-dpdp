// Project: DPDP. Change: CHG-DPDP-20261225-001 (2026-12-25).
// Purpose: when the mail provider says "too many requests" (HTTP 429), wait and ask again, so a busy Monday run does not leave
// e-mails for the later retry job. Only 429 is repeated: it means the message was NOT accepted, so it cannot be sent twice.
// Any other answer, and any network error, goes back to the caller unchanged.

export const RESEND_MAX_TRIES = 4
const MAX_WAIT_MS = 5_000

/** The provider's Retry-After (seconds) when it gives a usable one, else 1 s, 2 s, 4 s. Never more than 5 s. */
export function busyWaitMs(retryAfter: string | null, attempt: number): number {
  const seconds = Number(retryAfter)
  const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000 * 2 ** (attempt - 1)
  return Math.min(ms, MAX_WAIT_MS)
}

export async function sendWithBusyRetry(
  send: () => Promise<Response>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await send()
    if (res.status !== 429 || attempt >= RESEND_MAX_TRIES) return res
    await sleep(busyWaitMs(res.headers.get("retry-after"), attempt))
  }
}
