/**
 * Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
 * Purpose: the read-only public page of one client, /o/<slug> (plan step DPDP-042).
 * DRAFT: the owner has NOT approved this wording or layout (DPDP-045). It is off unless the Pages variable
 * CLIENT_PAGES_ENABLED is exactly "on", it is noindex, and it shows a draft banner.
 * PURE (WHATWG Request/Response/fetch only) so `bun test` can drive it. It sends only the publishable key, never a session.
 */
export type ClientPageEnv = { CLIENT_PAGES_ENABLED?: string; SUPABASE_ANON_KEY?: string; SUPABASE_URL?: string }
export type PublicClient = {
  name: string
  policy: { text: string; version: number; savedOn: string } | null
  officer: { name: string; email: string; designation: string | null } | null
}
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export const GRIEVANCE_TIMES = "We reply within 14 days. We resolve issues through mutual discussion within 90 days."
export const DRAFT_BANNER = "Draft: the wording of this page has not been approved yet."
const DEFAULT_URL = "https://pcrjmlpuqsbocqfwoxod.supabase.co"
const HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const shell = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px;line-height:1.5;color:#1a1a2e}.policy{white-space:pre-wrap;overflow-wrap:anywhere}.draft{border:2px dashed #8a5a00;padding:8px}@media print{button,#copied{display:none}body{max-width:none;padding:0}}</style></head>
<body>${body}</body></html>`

export function renderClientPage(c: PublicClient): string {
  const officer = c.officer
    ? `<h2>Grievance Officer</h2><p>${esc(c.officer.name)}${c.officer.designation ? `, ${esc(c.officer.designation)}` : ""}<br><a href="mailto:${esc(encodeURIComponent(c.officer.email).replace("%40", "@"))}">${esc(c.officer.email)}</a></p>`
    : ""
  const policy = c.policy ? `<h2>DPDP policy</h2><p>Version ${Number(c.policy.version)}, saved ${esc(c.policy.savedOn)}</p><div class="policy">${esc(c.policy.text)}</div>` : ""
  return shell(`${esc(c.name)}: DPDP policy`, `<p class="draft">${DRAFT_BANNER}</p><h1>${esc(c.name)}</h1>${policy}${officer}<p>${GRIEVANCE_TIMES}</p>
<p><button type="button" id="copy">Copy link</button> <span id="copied" role="status"></span></p>
<script>document.getElementById("copy").addEventListener("click",function(){navigator.clipboard.writeText(location.href).then(function(){document.getElementById("copied").textContent="Link copied."})})</script>`)
}

const notFound = (status = 404) => new Response(shell("Page not found", "<h1>Page not found</h1>"), { status, headers: HEADERS })

export async function serveClientPage(request: Request, slug: string, env: ClientPageEnv, fetchImpl: FetchLike = fetch): Promise<Response> {
  const method = request.method.toUpperCase()
  if (method !== "GET" && method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } })
  const key = env.SUPABASE_ANON_KEY
  // Unpublished by default: without the switch, no slug is even looked up.
  if (env.CLIENT_PAGES_ENABLED !== "on" || !key || !/^[a-z0-9-]{1,200}$/.test(slug)) return notFound()
  try {
    const res = await fetchImpl(`${(env.SUPABASE_URL || DEFAULT_URL).replace(/\/+$/, "")}/rest/v1/rpc/dpdp_public_page`, {
      method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return notFound(503)
    const data = (await res.json()) as PublicClient | null
    if (!data?.name) return notFound()
    return new Response(renderClientPage(data), { status: 200, headers: HEADERS })
  } catch {
    return notFound(503)
  }
}
