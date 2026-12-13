// Sign-in LINK MAIL SENDER, the production entry point (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINMAIL. Date: 2026-12-13.
// Plain English: the only sender the app uses. It always takes the wording from the code constant in console-signin-wording.ts,
// never from a caller. The build logic (and its refusals) lives in console-signin-mail-core.ts, which the tests use directly.
import { SIGNIN_MAIL_WORDING } from "./console-signin-wording"
import { buildSigninSender, type SendFn, type SigninMailEnv } from "./console-signin-mail-core"

export type { SendFn, SigninMailEnv } from "./console-signin-mail-core"

export function makeSigninSender(fetchImpl: typeof fetch, env: SigninMailEnv): SendFn {
  return buildSigninSender(SIGNIN_MAIL_WORDING, fetchImpl, env)
}
