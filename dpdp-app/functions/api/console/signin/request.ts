// Cloudflare Pages Function: POST /api/console/signin/request (P07 mounting PR, flag OFF). See _signin-wiring.ts.
// Plain English: asks for a sign-in link. Answers 404 while the flag is off. Passes the send to ctx.waitUntil so the
// mail finishes after the answer is sent (must-fix b). The route itself decides the neutral answer and the audit.
import { handleSignInRequest } from "../../../../src/lib/console-signin-route"

import { liveDeps, notFound, preBodyGate, readJson, signinFlagOn, unconfigured, type WiringEnv } from "../_signin-wiring"

type Ctx = { request: Request; env: WiringEnv; waitUntil: (p: Promise<unknown>) => void }

export const onRequestPost = async (ctx: Ctx): Promise<Response> => {
  // The flag is checked first. The live wiring is read only when the flag is on, so a flag-off request touches nothing.
  if (!signinFlagOn) return notFound()
  const deps = liveDeps(ctx.env)
  // Order (audit W): flag off = 404, no wiring = 503, not JSON = 415; only then is the body read.
  const gate = preBodyGate(signinFlagOn, deps, ctx.request.headers.get("content-type"))
  if (gate !== null) return gate
  if (deps === null) return unconfigured() // unreachable: the gate already answered; this line narrows the type
  const body = await readJson(ctx.request)
  // The IP is the edge-supplied client address. It is used only as a rate-limit key, never stored raw in an audit line.
  const ip = ctx.request.headers.get("cf-connecting-ip") ?? "unknown"
  const result = await handleSignInRequest({ ...deps, background: (task) => ctx.waitUntil(task) }, { ip, body })
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" },
  })
}
