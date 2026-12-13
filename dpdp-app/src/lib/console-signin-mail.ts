// Sign-in LINK MAIL SENDER (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINMAIL. Date: 2026-12-13.
// Plain English: sends the one-time sign-in link to the exact address typed (only a registered address ever reaches this).
// Rules: (1) it refuses to send unless the wording is approved IN CODE (console-signin-wording.ts) AND the env flag
// DPDP_SIGNIN_WORDING_APPROVED = "1" is set; (2) the wording comes only from that module, never from a caller; (3) the
// token goes into the link's FRAGMENT (#token=...), which browsers never send to a server or write to a log: the sign-in
// page reads it and POSTs it; (4) errors carry no address and no token; (5) the mail call has a 10 second timeout.
// The fetch function is injected, so tests never reach the network.
import { SIGNIN_MAIL_WORDING, type SigninMailWording } from "./console-signin-wording"

export type SigninMailEnv = {
  DPDP_SIGNIN_MAIL_KEY?: unknown // secret: set in the Pages dashboard, never in the repo
  DPDP_SIGNIN_MAIL_FROM?: unknown // a verified sender address (owner decision D2)
  DPDP_SIGNIN_LINK_BASE?: unknown // for example https://dpdp.veridian-aios.com
  DPDP_SIGNIN_WORDING_APPROVED?: unknown // must be "1" as well as the code constant
}

export type SendFn = (to: string, token: string) => Promise<void>

const text = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : null)

// Builds the sender from a given wording. Only the exported public entry point below passes the real constant; the
// underscore-named export exists so tests can check the link and request shape with approved test wording.
// Plain English: it still refuses unless the wording says approved AND the environment switch is on.
export function _buildSigninSenderForTest(wording: SigninMailWording, fetchImpl: typeof fetch, env: SigninMailEnv): SendFn {
  // Refuse before anything is built: the wording must be approved in code AND switched on in the environment.
  if (wording.approved !== true) throw new Error("sign-in mail is not enabled: wording not approved in code")
  if (env.DPDP_SIGNIN_WORDING_APPROVED !== "1") throw new Error("sign-in mail is not enabled: wording not approved")
  const key = text(env.DPDP_SIGNIN_MAIL_KEY)
  const from = text(env.DPDP_SIGNIN_MAIL_FROM)
  const base = text(env.DPDP_SIGNIN_LINK_BASE)
  if (!key || !from || !base) throw new Error("sign-in mail is not configured")
  if (!/^https:\/\//.test(base)) throw new Error("the link base must be https")
  return async (to: string, token: string): Promise<void> => {
    // The token is in the FRAGMENT: browsers do not send it to a server and do not write it to a log.
    const link = `${base.replace(/\/$/, "")}/console/signin#token=${encodeURIComponent(token)}`
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: wording.subject, text: `${wording.body}\n\n${link}` }),
      signal: AbortSignal.timeout(10_000),
    })
    // Never echo the response body: it may repeat the address.
    if (!res.ok) throw new Error(`sign-in mail refused (status ${res.status})`)
  }
}

// The only public entry point: the wording is the code constant, never a caller's text.
export function makeSigninSender(fetchImpl: typeof fetch, env: SigninMailEnv): SendFn {
  return _buildSigninSenderForTest(SIGNIN_MAIL_WORDING, fetchImpl, env)
}
