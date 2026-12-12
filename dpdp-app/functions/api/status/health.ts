// Cloudflare Pages Function: GET /api/status/health -- see _health.ts.
import { healthResponse } from "./_health"

export const onRequest = (ctx: { request: Request }) => healthResponse(ctx.request.method)
