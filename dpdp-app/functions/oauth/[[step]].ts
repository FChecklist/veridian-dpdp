// Cloudflare Pages Function for /oauth/* (sign-in for the assistant connector). Logic: functions/_mcp/oauth.ts.
import type { Env } from "../_mcp/common"
import { handleOauth } from "../_mcp/oauth"

export const onRequest = (ctx: { request: Request; env: Env; params: { step?: string | string[] } }) =>
  handleOauth({ env: ctx.env, fetch: (u, i) => fetch(u, i), now: Date.now }, ctx.request, [ctx.params.step ?? []].flat().join("/"))
