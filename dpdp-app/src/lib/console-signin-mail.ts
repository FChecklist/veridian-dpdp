// Sign-in LINK MAIL SENDER (P07 live wiring, part). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINMAIL. Date: 2026-12-13.
// Plain English: sends the one-time sign-in link to the exact address typed (only a registered address ever reaches this).
// Rules: (1) it refuses to send at all unless the owner has approved the wording (DPDP_SIGNIN_WORDING_APPROVED = "1");
// (2) the token goes only into the link, never into a log; (3) errors carry no address and no token.
// The fetch function is injected, so tests never reach the network.
export type SigninMailEnv = {
  DPDP_SIGNIN_MAIL_KEY?: unknown // secret: set in the Pages dashboard, never in the repo
  DPDP_SIGNIN_MAIL_FROM?: unknown // a verified sender address (owner decision D2)
  DPDP_SIGNIN_LINK_BASE?: unknown // for example https://dpdp.veridian-aios.com
  DPDP_SIGNIN_WORDING_APPROVED?: unknown // must be "1" after the owner approves the wording (SCREEN_WORDING_OWNER_ITEMS.md)
}

export type SendFn = (to: string, token: string) => Promise<void>

const text = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : null)

export function makeSigninSender(fetchImpl: typeof fetch, env: SigninMailEnv, subject: string, body: string): SendFn {
  // Refuse before anything is built: no wording approval, no send.
  if (env.DPDP_SIGNIN_WORDING_APPROVED !== "1") throw new Error("sign-in mail is not enabled: wording not approved")
  const key = text(env.DPDP_SIGNIN_MAIL_KEY)
  const from = text(env.DPDP_SIGNIN_MAIL_FROM)
  const base = text(env.DPDP_SIGNIN_LINK_BASE)
  if (!key || !from || !base) throw new Error("sign-in mail is not configured")
  if (!/^https:\/\//.test(base)) throw new Error("the link base must be https")
  return async (to: string, token: string): Promise<void> => {
    const link = `${base.replace(/\/$/, "")}/console/signin?token=${encodeURIComponent(token)}`
    // A hung mail API must not hold the request: the call is cut off after 10 seconds and answered as a refused send.
    // The link is in the query string; the sign-in page must strip it from the address bar and send Referrer-Policy: no-referrer
    // (an owner or builder step for the sign-in page, listed in the owner items).
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text: `${body}\n\n${link}` }),
      signal: AbortSignal.timeout(10_000),
    })
    // Never echo the response body: it may repeat the address.
    if (!res.ok) throw new Error(`sign-in mail refused (status ${res.status})`)
  }
}
