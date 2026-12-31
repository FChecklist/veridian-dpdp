// Project: DPDP  Version: unreleased (connector)  Date: 2026-12-26
// Purpose: shared pieces of the assistant connector (MCP server + OAuth). Pure: WHATWG types and Web Crypto only, so bun can test it.
//
// How it fits together, in plain words:
//   1. A person signs in on our own page (/app/connect/) with the usual e-mail code and presses Allow.
//   2. That makes one ordinary AI work link for them, which is shown to nobody. The connector keeps it only inside encrypted
//      tokens. So the database decides everything, exactly as for a pasted link: which organisation, which role, what may
//      change, the call log, the audit trail, the rate limit, and switching it off ("Your AI links" in the app).
//   3. The assistant calls /mcp with a short-lived token.
// The whole connector is off until the Pages secret MCP_TOKEN_KEY is set.

export type D1Like = {
  prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown>; first<T = unknown>(): Promise<T | null> }; run(): Promise<unknown> }
}
export type Env = {
  /** Secret, at least 32 characters. Absent = the connector is off. */
  MCP_TOKEN_KEY?: string
  /** "1" = read-only: every tool that writes is refused. */
  MCP_WRITES_OFF?: string
  /** Shared secret that lets the AI link service believe the forwarded address (same value as DPDP_VISIT_PROXY_KEY). */
  VISIT_PROXY_KEY?: string
  /** The D1 database the site already has; holds only one-time-use marks and counters. */
  DB?: D1Like
}
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>
export type Deps = { env: Env; fetch: FetchLike; now: () => number }

/** The connector answers only on these hosts (and on a local development server). */
const HOSTS = new Set(["app.veridian-aios.com", "dpdp.veridian-aios.com", "veridian-aios.com"])
export function originOf(request: Request): string | null {
  const u = new URL(request.url)
  if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return u.origin
  return u.protocol === "https:" && HOSTS.has(u.hostname) ? u.origin : null
}

export const enabled = (env: Env): boolean => (env.MCP_TOKEN_KEY?.length ?? 0) >= 32 && !!env.DB

export function reply(status: number, body: unknown, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...(extra ?? {}) },
  })
}
export const oauthError = (status: number, error: string, description: string): Response => reply(status, { error, error_description: description })

const enc = new TextEncoder()
export const b64url = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const unb64url = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
export const sha256 = async (s: string): Promise<string> => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))))
export const randomId = (): string => b64url(crypto.getRandomValues(new Uint8Array(18)))

async function aesKey(env: Env): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`dpdp-mcp-v1:${env.MCP_TOKEN_KEY}`))
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
}

export type Kind = "client" | "request" | "code" | "access" | "refresh"

/** Encrypt and sign (AES-GCM). The kind is bound in, so one sort of token can never be used as another. */
export async function seal(env: Env, kind: Kind, data: Record<string, unknown>): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(kind) }, await aesKey(env), enc.encode(JSON.stringify(data)))
  const all = new Uint8Array(12 + out.byteLength)
  all.set(iv)
  all.set(new Uint8Array(out), 12)
  return b64url(all)
}

/** null when the text is not one of ours, is of another kind, or has expired (`exp`, in seconds). */
export async function open<T>(d: Deps, kind: Kind, text: unknown): Promise<T | null> {
  if (typeof text !== "string" || text.length < 20 || text.length > 4096) return null
  try {
    const all = unb64url(text)
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), additionalData: enc.encode(kind) }, await aesKey(d.env), all.slice(12))
    const data = JSON.parse(new TextDecoder().decode(plain)) as { exp?: unknown }
    if (typeof data.exp === "number" && data.exp <= Math.floor(d.now() / 1000)) return null
    return data as T
  } catch {
    return null
  }
}

// ---- one-time marks and counters (no personal data: random ids, hashes and numbers only) ----

const ready = new WeakSet<object>()
async function table(d: Deps): Promise<D1Like> {
  const db = d.env.DB!
  if (!ready.has(db)) {
    await db.prepare("CREATE TABLE IF NOT EXISTS mcp_mark (k TEXT PRIMARY KEY, n INTEGER NOT NULL, exp INTEGER NOT NULL)").run()
    ready.add(db)
  }
  return db
}

/** Add one to a counter that lives `ttl` seconds; returns the new count. A first use returns 1. */
export async function hit(d: Deps, key: string, ttl: number): Promise<number> {
  const db = await table(d)
  const now = Math.floor(d.now() / 1000)
  await db.prepare("DELETE FROM mcp_mark WHERE exp <= ?1").bind(now).run()
  const row = await db.prepare("INSERT INTO mcp_mark (k, n, exp) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n").bind(key, now + ttl).first<{ n: number }>()
  if (!row) throw new Error("counter unavailable")
  return row.n
}
export async function has(d: Deps, key: string): Promise<boolean> {
  const db = await table(d)
  return !!(await db.prepare("SELECT 1 AS x FROM mcp_mark WHERE k = ?1 AND exp > ?2").bind(key, Math.floor(d.now() / 1000)).first())
}

/** The time (seconds) a key was first marked; the first caller gets the present time. One statement, so parallel calls agree. */
export async function firstMarked(d: Deps, key: string, ttl: number): Promise<number> {
  const db = await table(d)
  const now = Math.floor(d.now() / 1000)
  const row = await db.prepare("INSERT INTO mcp_mark (k, n, exp) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET n = n RETURNING n").bind(key, now, now + ttl).first<{ n: number }>()
  if (!row) throw new Error("counter unavailable")
  return row.n
}

export const callerIp = (r: Request): string => r.headers.get("cf-connecting-ip") ?? "local"
