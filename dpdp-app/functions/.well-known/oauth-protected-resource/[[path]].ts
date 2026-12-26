// Protected resource metadata (RFC 9728) for /mcp.
import type { Env } from "../../_mcp/common"
import { handleMetadata } from "../../_mcp/oauth"

export const onRequest = (ctx: { request: Request; env: Env }) => handleMetadata({ env: ctx.env, fetch: (u, i) => fetch(u, i), now: Date.now }, ctx.request, "resource")
