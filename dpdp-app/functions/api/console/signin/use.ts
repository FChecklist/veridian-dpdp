// Cloudflare Pages Function: POST /api/console/signin/use (P07 mounting PR, flag OFF). See _signin-wiring.ts.
// Plain English: uses a sign-in link once. Answers 404 while the flag is off. The answer never echoes the address.
import { handleSignInUse } from "../../../../src/lib/console-signin-route"
import { liveDeps, notFound, readJson, signinFlagOn, unconfigured, type WiringEnv } from "../_signin-wiring"

type Ctx = { request: Request; env: WiringEnv }

export const onRequestPost = async (ctx: Ctx): Promise<Response> => {
  if (!signinFlagOn) return notFound()
  const deps = liveDeps(ctx.env)
  if (deps === null) return unconfigured()
  const body = await readJson(ctx.request)
  // The IP is the edge-supplied client address. It is used only as a rate-limit key (keyed hash), never stored raw.
  const ip = ctx.request.headers.get("cf-connecting-ip") ?? "unknown"
  const result = await handleSignInUse(deps, { ip, body })
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  })
}
