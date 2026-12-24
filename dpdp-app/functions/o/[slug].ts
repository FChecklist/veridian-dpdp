// Cloudflare Pages Function: GET /o/<slug> -- one published client's read-only page. DRAFT and off by default; see src/lib/client-page.ts.
import { serveClientPage, type ClientPageEnv } from "../../src/lib/client-page"

export const onRequest = (ctx: { request: Request; env: ClientPageEnv; params: { slug: string } }) => serveClientPage(ctx.request, String(ctx.params.slug), ctx.env)
