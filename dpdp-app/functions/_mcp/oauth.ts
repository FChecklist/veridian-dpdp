// Project: DPDP  Date: 2026-12-26
// Purpose: OAuth 2.1 for the assistant connector: discovery documents, client registration, authorization code with PKCE
// (S256 only), rotating refresh tokens and revocation. Sign-in itself is the product's own e-mail code on /app/connect/.
import { callerIp, enabled, has, hit, oauthError, open, originOf, randomId, reply, seal, sha256, type Deps } from "./common"
import { callLink } from "./upstream"

export const SCOPE_READ = "dpdp:read"
export const SCOPE_EDIT = "dpdp:edit"
const ACCESS_TTL = 3600

/** First release: Claude only, plus a program running on the person's own computer (testing tools). */
const CALLBACKS = new Set(["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"])
export function allowedRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 300) return false
  if (CALLBACKS.has(uri)) return true
  try {
    const u = new URL(uri)
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1") && !u.username && !u.hash
  } catch {
    return false
  }
}

export function resourceMetadata(origin: string) {
  return { resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: [SCOPE_READ, SCOPE_EDIT], bearer_methods_supported: ["header"], resource_name: "VERIDIAN DPDP" }
}
export function serverMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE_READ, SCOPE_EDIT],
    authorization_response_iss_parameter_supported: true,
  }
}

type Client = { uris: string[]; name: string }
type AuthRequest = { exp: number; cid: string; uri: string; state: string; cc: string; origin: string; jti: string }
export type Grant = { exp: number; gid: string; key: string; level: 0 | 1; linkExp: number; cid: string; aud: string; jti?: string }
type Code = Grant & { uri: string; cc: string }

async function limited(d: Deps, r: Request, what: string, max: number, ttl: number): Promise<boolean> {
  return (await hit(d, `rl:${what}:${await sha256(callerIp(r))}`, ttl)) > max
}
const tooMany = () => oauthError(429, "temporarily_unavailable", "Too many tries. Wait a few minutes.")

async function form(r: Request): Promise<URLSearchParams> {
  const t = await r.text()
  return new URLSearchParams(t.length > 16384 ? "" : t)
}
async function jsonBody(r: Request): Promise<Record<string, unknown>> {
  try {
    const t = await r.text()
    const v = t.length > 16384 ? null : JSON.parse(t)
    return v && typeof v === "object" && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

async function register(d: Deps, r: Request): Promise<Response> {
  if (await limited(d, r, "reg", 20, 3600)) return tooMany()
  const b = await jsonBody(r)
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris : []
  if (uris.length < 1 || uris.length > 5 || !uris.every(allowedRedirect)) return oauthError(400, "invalid_redirect_uri", "This connector accepts Claude only for now.")
  const name = typeof b.client_name === "string" ? b.client_name.slice(0, 60) : "Assistant"
  const client_id = await seal(d.env, "client", { uris, name })
  return reply(201, { client_id, client_name: name, redirect_uris: uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" })
}

async function authorize(d: Deps, r: Request, origin: string): Promise<Response> {
  const q = new URL(r.url).searchParams
  const clientId = q.get("client_id") ?? ""
  const client = await open<Client>(d, "client", clientId)
  const uri = q.get("redirect_uri") ?? ""
  // An unknown client or address is shown here, never redirected to.
  if (!client || !client.uris.includes(uri) || !allowedRedirect(uri)) return oauthError(400, "invalid_request", "Unknown assistant or return address. Start again from your assistant.")
  const back = (error: string) => Response.redirect(`${uri}${uri.includes("?") ? "&" : "?"}${new URLSearchParams({ error, state: q.get("state") ?? "", iss: origin })}`, 302)
  if (q.get("response_type") !== "code") return back("unsupported_response_type")
  const cc = q.get("code_challenge") ?? ""
  if (q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(cc)) return back("invalid_request")
  const resource = q.get("resource")?.replace(/\/$/, "")
  if (resource && resource !== `${origin}/mcp` && resource !== origin) return back("invalid_target")
  const req = await seal(d.env, "request", {
    exp: Math.floor(d.now() / 1000) + 900, cid: await sha256(clientId), uri, state: (q.get("state") ?? "").slice(0, 500), cc, origin, jti: randomId(),
  })
  // In the fragment, so it is never sent to a server or written to a log.
  return new Response(null, { status: 302, headers: { location: `${origin}/app/connect/#req=${req}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } })
}

/** Our own consent page only: a browser sets Origin, and a JSON POST from another site is preflighted and never allowed. */
const fromOurPage = (r: Request, origin: string) => r.headers.get("origin") === origin && /^application\/json/i.test(r.headers.get("content-type") ?? "")

async function approve(d: Deps, r: Request, origin: string): Promise<Response> {
  if (!fromOurPage(r, origin)) return oauthError(403, "access_denied", "Approve from the VERIDIAN page.")
  if (await limited(d, r, "approve", 30, 600)) return tooMany()
  const b = await jsonBody(r)
  const req = await open<AuthRequest>(d, "request", b.req)
  if (!req || req.origin !== origin) return oauthError(400, "invalid_request", "This request has expired. Start again from your assistant.")
  const sep = req.uri.includes("?") ? "&" : "?"
  // Looking at the request (to show where it returns to) uses nothing up.
  if (b.action === "look") return reply(200, { returnsTo: new URL(req.uri).host })
  if (b.action === "deny") return reply(200, { redirect: `${req.uri}${sep}${new URLSearchParams({ error: "access_denied", state: req.state, iss: origin })}` })
  const key = typeof b.linkKey === "string" && /^[A-Za-z0-9_-]{16,256}$/.test(b.linkKey) ? b.linkKey : ""
  if (!key) return oauthError(400, "invalid_request", "Nothing to approve.")
  // The database says what this link is: its level and end date are read from it, never taken from the page.
  const ctx = await callLink(d, key, "/context", { caller: r })
  const link = (ctx.body as { link?: { authorityLevel?: number; expiresAt?: string } })?.link
  if (ctx.status !== 200 || !link?.expiresAt) return oauthError(400, "access_denied", "The permission could not be checked. Try again.")
  if ((await hit(d, `req:${req.jti}`, 900)) > 1) return oauthError(400, "invalid_request", "This request was already used. Start again from your assistant.")
  const code = await seal(d.env, "code", {
    exp: Math.floor(d.now() / 1000) + 60, gid: randomId(), key, level: link.authorityLevel === 1 ? 1 : 0, linkExp: Math.floor(Date.parse(link.expiresAt) / 1000),
    cid: req.cid, uri: req.uri, cc: req.cc, aud: `${origin}/mcp`,
  })
  return reply(200, { redirect: `${req.uri}${sep}${new URLSearchParams({ code, state: req.state, iss: origin })}` })
}

async function issue(d: Deps, g: Grant): Promise<Response> {
  const now = Math.floor(d.now() / 1000)
  const left = g.linkExp - now
  if (left <= 0) return oauthError(400, "invalid_grant", "This connection has ended. Connect again.")
  const access = Math.min(ACCESS_TTL, left)
  const base = { gid: g.gid, key: g.key, level: g.level, linkExp: g.linkExp, cid: g.cid, aud: g.aud }
  return reply(200, {
    token_type: "Bearer",
    access_token: await seal(d.env, "access", { ...base, exp: now + access }),
    expires_in: access,
    refresh_token: await seal(d.env, "refresh", { ...base, exp: g.linkExp, jti: randomId() }),
    scope: g.level === 1 ? `${SCOPE_READ} ${SCOPE_EDIT}` : SCOPE_READ,
  })
}

const remaining = (d: Deps, g: Grant) => Math.max(60, g.linkExp - Math.floor(d.now() / 1000))
/** Switch one connection off everywhere (a code or refresh token used twice, or the assistant asked). */
const kill = (d: Deps, g: Grant) => hit(d, `dead:${g.gid}`, remaining(d, g))

async function token(d: Deps, r: Request): Promise<Response> {
  if (await limited(d, r, "token", 60, 60)) return tooMany()
  const f = await form(r)
  const cid = await sha256(f.get("client_id") ?? "")
  if (f.get("grant_type") === "authorization_code") {
    const c = await open<Code>(d, "code", f.get("code"))
    const verifier = f.get("code_verifier") ?? ""
    if (!c || c.cid !== cid || c.uri !== f.get("redirect_uri") || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || (await sha256(verifier)) !== c.cc) {
      return oauthError(400, "invalid_grant", "The code is not valid.")
    }
    if ((await hit(d, `code:${c.gid}`, 120)) > 1) {
      await kill(d, c)
      return oauthError(400, "invalid_grant", "The code was already used.")
    }
    return issue(d, c)
  }
  if (f.get("grant_type") === "refresh_token") {
    const g = await open<Grant>(d, "refresh", f.get("refresh_token"))
    if (!g || g.cid !== cid || (await has(d, `dead:${g.gid}`))) return oauthError(400, "invalid_grant", "Connect again.")
    if ((await hit(d, `rt:${g.jti}`, remaining(d, g))) > 1) {
      await kill(d, g)
      return oauthError(400, "invalid_grant", "Connect again.")
    }
    // Switched off in the app, expired, or the person left the organisation: no new token.
    const ctx = await callLink(d, g.key, "/context", { caller: r })
    if (ctx.status === 410 || ctx.status === 403 || ctx.status === 404) return oauthError(400, "invalid_grant", "This connection was switched off. Connect again.")
    return issue(d, g)
  }
  return oauthError(400, "unsupported_grant_type", "Use authorization_code or refresh_token.")
}

async function revoke(d: Deps, r: Request): Promise<Response> {
  if (await limited(d, r, "revoke", 30, 60)) return tooMany()
  const t = (await form(r)).get("token")
  const g = (await open<Grant>(d, "refresh", t)) ?? (await open<Grant>(d, "access", t))
  if (g) await kill(d, g)
  return reply(200, {})
}

/** /oauth/<step> */
export async function handleOauth(d: Deps, r: Request, step: string): Promise<Response> {
  const origin = originOf(r)
  if (!origin) return reply(404, { error: "not_found" })
  if (!enabled(d.env)) return oauthError(503, "temporarily_unavailable", "The assistant connector is not switched on yet.")
  if (step === "authorize" && r.method === "GET") return authorize(d, r, origin)
  if (r.method !== "POST") return reply(405, { error: "method_not_allowed" }, { allow: step === "authorize" ? "GET" : "POST" })
  if (step === "register") return register(d, r)
  if (step === "approve") return approve(d, r, origin)
  if (step === "token") return token(d, r)
  if (step === "revoke") return revoke(d, r)
  return reply(404, { error: "not_found" })
}

export function handleMetadata(d: Deps, r: Request, which: "resource" | "server"): Response {
  const origin = originOf(r)
  if (!origin || !enabled(d.env)) return reply(404, { error: "not_found" })
  return reply(200, which === "resource" ? resourceMetadata(origin) : serverMetadata(origin), { "access-control-allow-origin": "*" })
}
