// Cloudflare Pages Function: GET /api/status/health -- the one address a monitor calls to ask "is the site up, and which version is it?".
// Answers 200 with {"ok":true,"version":"0.2.11"} and nothing else: no secrets, no database call, no environment value, nothing that can fail
// for a reason outside this file. HEAD works the same (no body); any other method answers 405.
// SITE_VERSION is pinned equal to package.json and public/version.json by src/lib/release-0-2-2.test.ts, so a release that forgets it fails.
export const SITE_VERSION = "0.2.11"
const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" }

export function healthResponse(method: string): Response {
  const m = method.toUpperCase()
  if (m !== "GET" && m !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } })
  return new Response(m === "HEAD" ? null : JSON.stringify({ ok: true, version: SITE_VERSION }), { status: 200, headers: HEADERS })
}
