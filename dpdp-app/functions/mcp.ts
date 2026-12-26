// Cloudflare Pages Function for /mcp (the assistant connector). Logic: functions/_mcp/; tests: src/lib/mcp-connector.test.ts.
import type { Env } from "./_mcp/common"
import { handleMcp } from "./_mcp/server"

export const onRequest = (ctx: { request: Request; env: Env }) => handleMcp({ env: ctx.env, fetch: (u, i) => fetch(u, i), now: Date.now }, ctx.request)
