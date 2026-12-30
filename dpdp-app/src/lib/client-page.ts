/**
 * Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
 * Purpose: the read-only public page of one client, /o/<slug> (plan step DPDP-042).
 * It is off unless the Pages variable CLIENT_PAGES_ENABLED is exactly "on", and it is noindex.
 * The note at the foot says who prepared the standard wording; the policy text itself is the client's own.
 * PURE (WHATWG Request/Response/fetch only) so `bun test` can drive it. It sends only the publishable key, never a session.
 */
export type ClientPageEnv = { CLIENT_PAGES_ENABLED?: string; SUPABASE_ANON_KEY?: string; SUPABASE_URL?: string; PUBLIC_REQUEST_KEY?: string; TURNSTILE_SITE_KEY?: string; TURNSTILE_SECRET_KEY?: string }
export type PublicClient = {
  name: string
  policy: { text: string; version: number; savedOn: string } | null
  officer: { name: string; email: string; designation: string | null } | null
}
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

// Point 19: the request form and its answers. The database (migration 0799) checks every rule and counts the limit.
const REQUEST_KINDS: [string, string][] = [["access", "See my data"], ["correction", "Correct my data"], ["erasure", "Delete my data"], ["nominee", "Name someone to act for me"], ["grievance", "Make a complaint"]]
const REQUEST_REFUSED: Record<string, string> = {
  type: "Please choose what you are asking for.",
  contact: "Please give an e-mail address or a phone number we can reply to.",
  message: "Please say in a few words what the complaint is about (3 to 300 characters), without any e-mail address or phone number.",
  limit: "Too many requests have arrived just now. Please try again later.",
}
const REQUEST_FORM = `<h2>Send a request</h2><form method="post"><p><label>What are you asking for?<br><select name="type">${REQUEST_KINDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label></p>
<p><label>Your e-mail address or phone number, for the reply<br><input name="contact" required maxlength="200"></label></p>
<p><label>For a complaint, what is it about? (a few words)<br><textarea name="message" maxlength="300" rows="3"></textarea></label></p>
<p>Your contact is used only to reply and is removed when the request is closed.</p><div class="cf-turnstile" data-sitekey="__SITE_KEY__"></div><p><button type="submit">Send the request</button></p></form>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`

// All three must be set on the website before the form exists: without a bot check there is no form.
const formConfigured = (env: ClientPageEnv) => !!(env.PUBLIC_REQUEST_KEY && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY)

export const GRIEVANCE_TIMES = "We reply within 14 days. We resolve issues through mutual discussion within 90 days."
export const WORDING_NOTE = "The standard wording of this page was drafted with AI and reviewed by the management of IT Services by Rajat Agarwal."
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
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px;line-height:1.5;color:#1a1a2e}.policy{white-space:pre-wrap;overflow-wrap:anywhere}.note{font-size:.85rem;color:#555}@media print{button,#copied{display:none}body{max-width:none;padding:0}}</style></head>
<body>${body}</body></html>`

export function renderClientPage(c: PublicClient, siteKey?: string): string {
  const officer = c.officer
    ? `<h2>Grievance Officer</h2><p>${esc(c.officer.name)}${c.officer.designation ? `, ${esc(c.officer.designation)}` : ""}<br><a href="mailto:${esc(encodeURIComponent(c.officer.email).replace("%40", "@"))}">${esc(c.officer.email)}</a></p>`
    : ""
  const policy = c.policy ? `<h2>DPDP policy</h2><p>Version ${Number(c.policy.version)}, saved ${esc(c.policy.savedOn)}</p><div class="policy">${esc(c.policy.text)}</div>` : ""
  return shell(`${esc(c.name)}: DPDP policy`, `<h1>${esc(c.name)}</h1>${policy}${officer}<p>${GRIEVANCE_TIMES}</p>
${siteKey ? REQUEST_FORM.replace("__SITE_KEY__", esc(siteKey)) : ""}
<p class="note">${WORDING_NOTE}</p>
<p><button type="button" id="copy">Copy link</button> <span id="copied" role="status"></span></p>
<script>document.getElementById("copy").addEventListener("click",function(){navigator.clipboard.writeText(location.href).then(function(){document.getElementById("copied").textContent="Link copied."})})</script>`)
}

const notFound = (status = 404) => new Response(shell("Page not found", "<h1>Page not found</h1>"), { status, headers: HEADERS })

export async function serveClientPage(request: Request, slug: string, env: ClientPageEnv, fetchImpl: FetchLike = fetch): Promise<Response> {
  const method = request.method.toUpperCase()
  if (method !== "GET" && method !== "HEAD" && method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } })
  const key = env.SUPABASE_ANON_KEY
  // Unpublished by default: without the switch, no slug is even looked up.
  if (env.CLIENT_PAGES_ENABLED !== "on" || !key || !/^[a-z0-9-]{1,200}$/.test(slug)) return notFound()
  if (method === "POST") return formConfigured(env) ? takeRequest(request, slug, env, key, fetchImpl) : notFound()
  try {
    const res = await fetchImpl(`${(env.SUPABASE_URL || DEFAULT_URL).replace(/\/+$/, "")}/rest/v1/rpc/dpdp_public_page`, {
      method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return notFound(503)
    const data = (await res.json()) as PublicClient | null
    if (!data?.name) return notFound()
    const form = formConfigured(env) && (await formReady(env.SUPABASE_URL || DEFAULT_URL, key, fetchImpl))
    return new Response(renderClientPage(data, form ? env.TURNSTILE_SITE_KEY : undefined), { status: 200, headers: HEADERS })
  } catch {
    return notFound(503)
  }
}

/** False when the database has not had migration 0799 or the key has not been set there: the form stays hidden. */
async function formReady(url: string, key: string, fetchImpl: FetchLike): Promise<boolean> {
  try {
    const res = await fetchImpl(`${url.replace(/\/+$/, "")}/rest/v1/rpc/dpdp_public_request_ready`, {
      method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(4000),
    })
    return res.ok && (await res.json()) === true
  } catch {
    return false
  }
}

async function isPerson(env: ClientPageEnv, answer: string, ip: string, fetchImpl: FetchLike): Promise<boolean> {
  if (!answer) return false
  // a generous limit: a slow answer from the check service must not turn a real person away
  const res = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY ?? "", response: answer, remoteip: ip }).toString(), signal: AbortSignal.timeout(20_000),
  })
  return res.ok && ((await res.json()) as { success?: boolean }).success === true
}

async function takeRequest(request: Request, slug: string, env: ClientPageEnv, key: string, fetchImpl: FetchLike): Promise<Response> {
  const url = env.SUPABASE_URL || DEFAULT_URL
  const page = (title: string, body: string, status: number) => new Response(shell(title, `<h1>${title}</h1><p>${body}</p><p><a href="">Back to the page</a></p>`), { status, headers: HEADERS })
  try {
    // A request body far larger than the form allows is turned away before it is read into fields.
    if (Number(request.headers.get("content-length") ?? "0") > 4000) return page("Request not sent", "The text is too long.", 413)
    const form = new URLSearchParams((await request.text()).slice(0, 4000))
    const ip = request.headers.get("cf-connecting-ip") ?? ""
    if (!(await isPerson(env, form.get("cf-turnstile-response") ?? "", ip, fetchImpl))) return page("Request not sent", "The check that you are a person did not pass. Please go back and try again.", 400)
    // Where the request came from, as a one-way mark, so that limits count each sender separately.
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.PUBLIC_REQUEST_KEY}|${ip}`))
    const source = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("")
    const res = await fetchImpl(`${url.replace(/\/+$/, "")}/rest/v1/rpc/dpdp_public_request`, {
      method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_slug: slug, p_type: form.get("type") ?? "", p_contact: form.get("contact") ?? "", p_message: form.get("message") ?? "", p_key: env.PUBLIC_REQUEST_KEY, p_source: source }), signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return page("Request not sent", "Something went wrong on our side. Please try again later.", 503)
    const data = (await res.json()) as { ok?: boolean; ref?: string; reason?: string }
    if (data.ok && data.ref) return page("Request received", `Your reference number is <b>${esc(data.ref)}</b>. Please keep it. ${GRIEVANCE_TIMES}`, 200)
    if (data.reason === "not_found") return notFound()
    return page("Request not sent", REQUEST_REFUSED[data.reason ?? ""] ?? "Please check the form and try again.", data.reason === "limit" ? 429 : 400)
  } catch {
    return page("Request not sent", "Something went wrong on our side. Please try again later.", 503)
  }
}
