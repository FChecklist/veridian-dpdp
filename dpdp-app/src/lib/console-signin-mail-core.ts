// Sign-in LINK MAIL SENDER, core (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINMAIL. Date: 2026-12-13.
// Plain English: builds the mail sender from a wording object and the environment. It has NO wording of its own and is not
// reachable by the app: console-signin-mail.ts is the only production entry point, and it passes the code wording. Tests use
// this file directly, with approved test wording, so the real wording is never changed for a test.
// Rules: (1) it refuses unless the wording is approved AND the env flag DPDP_SIGNIN_WORDING_APPROVED = "1" is set;
// (2) the token goes into the link's FRAGMENT (#token=...), which browsers never send to a server or write to a log;
// (3) errors carry no address and no token; (4) the mail call has a 10 second timeout.
import type { SigninMailWording } from "./console-signin-wording"

export type SigninMailEnv = {
  DPDP_SIGNIN_MAIL_KEY?: unknown // secret: set in the Pages dashboard, never in the repo
  DPDP_SIGNIN_MAIL_FROM?: unknown // a verified sender address (owner decision D2)
  DPDP_SIGNIN_LINK_BASE?: unknown // for example https://dpdp.veridian-aios.com
  DPDP_SIGNIN_WORDING_APPROVED?: unknown // must be "1" as well as the code constant
}

export type SendFn = (to: string, token: string) => Promise<void>

const text = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : null)

// EXPORTED FOR TESTS ONLY. The app never calls this with its own wording: production goes through makeSigninSender in
// console-signin-mail.ts, which always passes the code wording. Do not import this file from a route or a page.
export function buildSigninSender(wording: SigninMailWording, fetchImpl: typeof fetch, env: SigninMailEnv): SendFn {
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
