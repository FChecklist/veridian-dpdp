// Cloudflare Pages Function: POST /api/console/signin/use (P07 mounting PR, flag OFF). See _signin-wiring.ts.
// Plain English: uses a sign-in link once. Answers 404 while the flag is off. The answer never echoes the address.
import { handleSignInUse } from "../../../../src/lib/console-signin-route"

import { liveDeps, notFound, preBodyGate, readJson, signinFlagOn, unconfigured, type WiringEnv } from "../_signin-wiring"

type Ctx = { request: Request; env: WiringEnv }

export const onRequestPost = async (ctx: Ctx): Promise<Response> => {
  // The flag is checked first. The live wiring is read only when the flag is on, so a flag-off request touches nothing.
  if (!signinFlagOn) return notFound()
  const deps = liveDeps(ctx.env)
  // Order (audit W): flag off = 404, no wiring = 503, not JSON = 415; only then is the body read.
  const gate = preBodyGate(signinFlagOn, deps, ctx.request.headers.get("content-type"))
  if (gate !== null) return gate
  if (deps === null) return unconfigured() // unreachable: the gate already answered; this line narrows the type
  const body = await readJson(ctx.request)
  // The IP is the edge-supplied client address. It is used only as a rate-limit key (keyed hash), never stored raw.
  const ip = ctx.request.headers.get("cf-connecting-ip") ?? "unknown"
  const result = await handleSignInUse(deps, { ip, body })
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" },
  })
}
