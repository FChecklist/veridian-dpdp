// OAuth server metadata (RFC 8414) for the assistant connector.
import type { Env } from "../_mcp/common"
import { handleMetadata } from "../_mcp/oauth"

export const onRequest = (ctx: { request: Request; env: Env }) => handleMetadata({ env: ctx.env, fetch: (u, i) => fetch(u, i), now: Date.now }, ctx.request, "server")
