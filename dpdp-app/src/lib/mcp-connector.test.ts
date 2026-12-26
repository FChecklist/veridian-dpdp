// Project: DPDP  Date: 2026-12-26
// Purpose: the assistant connector end to end (sign-in, tokens, tools, isolation, limits) against a stand-in for the AI link
// service and a small stand-in for D1 built on bun's SQLite. No network, no database of ours, no e-mail.
import { Database } from "bun:sqlite"
import { beforeEach, describe, expect, test } from "bun:test"
import { sha256, type D1Like, type Deps } from "../../functions/_mcp/common"
import { addToClaudeUrl, allow, CONNECTOR_LABEL, requestFromHash, signedInEmail } from "./connector"
import type { DpdpClient } from "./client"
import { allowedRedirect, handleMetadata, handleOauth } from "../../functions/_mcp/oauth"
import { handleMcp } from "../../functions/_mcp/server"
import { DRAFT_VERBS, TOOLS } from "../../functions/_mcp/tools"

// Replies and RPC arguments are loose JSON in these tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
const ORIGIN = "https://app.veridian-aios.com"
const CALLBACK = "https://claude.ai/api/mcp/auth_callback"
const VERIFIER = "v".repeat(64)
const KEY_A = "a".repeat(64)
const KEY_B = "b".repeat(64)

function d1(): D1Like {
  const db = new Database(":memory:")
  const stmt = (sql: string, v: unknown[]) => ({
    run: async () => void db.query(sql).run(...(v as never[])),
    first: async <T,>() => (db.query(sql).get(...(v as never[])) as T | null) ?? null,
  })
  return { prepare: (sql) => ({ ...stmt(sql, []), bind: (...v) => stmt(sql, v) }) }
}

type Link = { org: string; level: 0 | 1; revoked: boolean; hideEmails?: boolean; label?: string }
let down: boolean
let links: Record<string, Link>
let seen: { url: string; method: string; headers: Record<string, string>; body?: string }[]
let clock: number
let deps: Deps

beforeEach(() => {
  links = { [KEY_A]: { org: "Org A", level: 1, revoked: false }, [KEY_B]: { org: "Org B", level: 0, revoked: false } }
  seen = []
  clock = Date.parse("2026-12-26T10:00:00Z")
  down = false
  deps = {
    env: { MCP_TOKEN_KEY: "test-only-key-".repeat(4), DB: d1() },
    now: () => clock,
    fetch: async (url, init) => {
      const headers = init?.headers as Record<string, string>
      seen.push({ url, method: init?.method ?? "GET", headers, body: init?.body as string | undefined })
      if (down) throw new Error("network")
      const key = headers["x-dpdp-link-key"]!
      const link = links[key]
      if (!link || link.revoked) return Response.json({ error: "This link has expired or was revoked" }, { status: 410 })
      return Response.json({
        org: { name: link.org }, base: `${ORIGIN}/ai/${key}`, notice: "PAYMENT PENDING", echo: key,
        link: { authorityLevel: link.level, expiresAt: "2027-01-25T10:00:00Z", hideEmails: link.hideEmails ?? true, label: link.label ?? CONNECTOR_LABEL },
      })
    },
  }
})

const post = (path: string, body: string, headers: Record<string, string>) => new Request(ORIGIN + path, { method: "POST", body, headers })
const jsonPost = (path: string, body: unknown, headers: Record<string, string> = {}) => post(path, JSON.stringify(body), { "content-type": "application/json", ...headers })
const formPost = (path: string, body: Record<string, string>) => post(path, new URLSearchParams(body).toString(), { "content-type": "application/x-www-form-urlencoded" })
const body = async (r: Response) => (await r.json()) as Json

async function register(): Promise<string> {
  return (await body(await handleOauth(deps, jsonPost("/oauth/register", { redirect_uris: [CALLBACK], client_name: "Claude" }), "register"))).client_id
}
async function authorize(clientId: string, extra: Record<string, string> = {}): Promise<Response> {
  const q = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: CALLBACK, state: "st", code_challenge: await sha256(VERIFIER), code_challenge_method: "S256",
    resource: `${ORIGIN}/mcp`, ...extra,
  })
  return handleOauth(deps, new Request(`${ORIGIN}/oauth/authorize?${q}`), "authorize")
}
const reqOf = (r: Response) => r.headers.get("location")!.split("#req=")[1]!
const approve = (req: string, linkKey: string, origin = ORIGIN) => handleOauth(deps, jsonPost("/oauth/approve", { req, linkKey }, { origin }), "approve")
const codeOf = async (r: Response) => new URL((await body(r)).redirect).searchParams.get("code")!
const exchange = (client_id: string, code: string, code_verifier = VERIFIER) =>
  handleOauth(deps, formPost("/oauth/token", { grant_type: "authorization_code", client_id, code, redirect_uri: CALLBACK, code_verifier }), "token")
const refresh = (client_id: string, refresh_token: string) => handleOauth(deps, formPost("/oauth/token", { grant_type: "refresh_token", client_id, refresh_token }), "token")

async function connect(key = KEY_A) {
  const clientId = await register()
  const code = await codeOf(await approve(reqOf(await authorize(clientId)), key))
  return { clientId, ...((await body(await exchange(clientId, code))) as { access_token: string; refresh_token: string; scope: string }) }
}
const rpc = (token: string, method: string, params?: unknown, headers: Record<string, string> = {}) =>
  handleMcp(deps, jsonPost("/mcp", { jsonrpc: "2.0", id: 1, method, params }, { authorization: `Bearer ${token}`, ...headers }))
const call = async (token: string, name: string, args: unknown = {}) => body(await rpc(token, "tools/call", { name, arguments: args }))

describe("switched off until configured", () => {
  test("no secret, a short secret or no store: nothing is served and nothing is called", async () => {
    for (const env of [{ DB: d1() }, { MCP_TOKEN_KEY: "short", DB: d1() }, { MCP_TOKEN_KEY: "x".repeat(40) }]) {
      const off = { ...deps, env }
      expect((await handleMcp(off, jsonPost("/mcp", {}))).status).toBe(503)
      expect((await handleOauth(off, jsonPost("/oauth/register", {}), "register")).status).toBe(503)
      expect(handleMetadata(off, new Request(`${ORIGIN}/.well-known/oauth-authorization-server`), "server").status).toBe(404)
    }
    expect(seen).toHaveLength(0)
  })
  test("unknown hosts are not served", async () => {
    expect((await handleMcp(deps, new Request("https://preview.pages.dev/mcp", { method: "POST" }))).status).toBe(404)
  })
})

describe("sign-in", () => {
  test("discovery: 401 points at the metadata, which names S256 and registration", async () => {
    const r = await handleMcp(deps, jsonPost("/mcp", { jsonrpc: "2.0", id: 1, method: "initialize" }))
    expect(r.status).toBe(401)
    expect(r.headers.get("www-authenticate")).toContain(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`)
    const meta = await body(handleMetadata(deps, new Request(`${ORIGIN}/.well-known/oauth-authorization-server`), "server"))
    expect(meta.code_challenge_methods_supported).toEqual(["S256"])
    expect(meta.registration_endpoint).toBe(`${ORIGIN}/oauth/register`)
  })
  test("only Claude's return addresses (or this computer) are accepted", async () => {
    expect(allowedRedirect(CALLBACK)).toBe(true)
    expect(allowedRedirect("http://localhost:6274/oauth/callback")).toBe(true)
    for (const bad of ["https://evil.example/cb", "https://claude.ai.evil.example/api/mcp/auth_callback", "http://claude.ai/api/mcp/auth_callback", "javascript:alert(1)"]) {
      expect(allowedRedirect(bad)).toBe(false)
    }
    expect((await handleOauth(deps, jsonPost("/oauth/register", { redirect_uris: ["https://evil.example/cb"] }), "register")).status).toBe(400)
    const r = await authorize(await register(), { redirect_uri: "https://evil.example/cb" })
    expect(r.status).toBe(400)
    expect(r.headers.get("location")).toBeNull()
  })
  test("PKCE S256 is required", async () => {
    const id = await register()
    expect((await authorize(id, { code_challenge_method: "plain" })).headers.get("location")).toContain("error=invalid_request")
    const code = await codeOf(await approve(reqOf(await authorize(id)), KEY_A))
    expect((await exchange(id, code, "w".repeat(64))).status).toBe(400)
    expect((await exchange(await register() + "x", code)).status).toBe(400)
  })
  test("approval only from our own page, once, and only for a working link", async () => {
    const req = reqOf(await authorize(await register()))
    expect((await approve(req, KEY_A, "https://evil.example")).status).toBe(403)
    expect((await approve(req, "z".repeat(64))).status).toBe(400)
    expect((await approve(req, KEY_A)).status).toBe(200)
    expect((await approve(req, KEY_B)).status).toBe(400)
  })
  test("a code used twice switches the connection off", async () => {
    const id = await register()
    const code = await codeOf(await approve(reqOf(await authorize(id)), KEY_A))
    const first = await body(await exchange(id, code))
    expect((await exchange(id, code)).status).toBe(400)
    expect((await rpc(first.access_token, "ping")).status).toBe(401)
  })
  test("refresh rotates; reuse of an old one switches the connection off", async () => {
    const c = await connect()
    const next = await body(await refresh(c.clientId, c.refresh_token))
    expect(next.refresh_token).not.toBe(c.refresh_token)
    clock += 61_000
    expect((await refresh(c.clientId, c.refresh_token)).status).toBe(400)
    expect((await refresh(c.clientId, next.refresh_token)).status).toBe(400)
    expect((await rpc(next.access_token, "ping")).status).toBe(401)
  })
  test("an old refresh token sent after its successor was used switches the connection off, even at once", async () => {
    const c = await connect()
    const second = await body(await refresh(c.clientId, c.refresh_token))
    const third = await body(await refresh(c.clientId, second.refresh_token))
    expect((await refresh(c.clientId, c.refresh_token)).status).toBe(400)
    expect((await rpc(third.access_token, "ping")).status).toBe(401)
  })
  test("a quick retry, after a lost reply or a network error, keeps the connection", async () => {
    const c = await connect()
    down = true
    expect((await refresh(c.clientId, c.refresh_token)).status).toBe(503)
    down = false
    clock += 600_000
    expect((await refresh(c.clientId, c.refresh_token)).status).toBe(200)
    clock += 5_000
    const again = await refresh(c.clientId, c.refresh_token)
    expect(again.status).toBe(200)
    const next = await body(again)
    expect((await refresh(c.clientId, next.refresh_token)).status).toBe(200)
    expect((await rpc(next.access_token, "ping")).status).toBe(200)
  })
  test("two parallel refreshes keep the connection", async () => {
    const c = await connect()
    const both = await Promise.all([refresh(c.clientId, c.refresh_token), refresh(c.clientId, c.refresh_token)])
    expect(both.map((r) => r.status)).toEqual([200, 200])
  })
  test("only a link with addresses hidden and the connector's name can be approved", async () => {
    expect(CONNECTOR_LABEL).toBe("Claude connector")
    for (const change of [{ hideEmails: false }, { label: "Monday email" }]) {
      links[KEY_A] = { org: "Org A", level: 1, revoked: false, ...change }
      expect((await approve(reqOf(await authorize(await register())), KEY_A)).status).toBe(400)
    }
  })
  test("the check while approving is not reported as a use of the link", async () => {
    await approve(reqOf(await authorize(await register())), KEY_A)
    const h = seen.at(-1)!.headers
    expect(h["user-agent"]).toBe("")
    expect(h["x-dpdp-client-ip"]).toBeUndefined()
  })
  test("access tokens expire; a refresh token is not an access token; revocation works", async () => {
    const c = await connect()
    expect((await rpc(c.refresh_token, "ping")).status).toBe(401)
    expect((await rpc(c.access_token, "ping")).status).toBe(200)
    clock += 3601_000
    expect((await rpc(c.access_token, "ping")).status).toBe(401)
    const next = await body(await refresh(c.clientId, c.refresh_token))
    await handleOauth(deps, formPost("/oauth/revoke", { token: next.refresh_token }), "revoke")
    expect((await rpc(next.access_token, "ping")).status).toBe(401)
  })
  test("switching the link off in the app ends the connection", async () => {
    const c = await connect()
    links[KEY_A]!.revoked = true
    expect((await rpc(c.access_token, "tools/call", { name: "dpdp_get_context", arguments: {} })).status).toBe(401)
    expect((await refresh(c.clientId, c.refresh_token)).status).toBe(400)
  })
  test("another website in a browser cannot call the endpoint", async () => {
    const c = await connect()
    expect((await rpc(c.access_token, "ping", undefined, { origin: "https://evil.example" })).status).toBe(403)
    expect((await rpc(c.access_token, "ping", undefined, { origin: "https://claude.ai" })).status).toBe(200)
  })
})

describe("tools", () => {
  test("initialize, list, annotations", async () => {
    const c = await connect()
    expect((await body(await rpc(c.access_token, "initialize", { protocolVersion: "2025-06-18" }))).result.protocolVersion).toBe("2025-06-18")
    const list = (await body(await rpc(c.access_token, "tools/list"))).result.tools as Json[]
    expect(list.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name))
    expect(list.length).toBeLessThan(20)
    for (const t of list) expect(typeof t.annotations.readOnlyHint).toBe("boolean")
    expect((await handleMcp(deps, jsonPost("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }, { authorization: `Bearer ${c.access_token}` }))).status).toBe(202)
  })
  test("no tool pays, confirms or takes an organisation", () => {
    for (const t of TOOLS) {
      expect(t.name).not.toMatch(/pay|bill|price|subscri|upgrade|confirm|_sign|publish|delete/i)
      expect(Object.keys(t.props).join(" ")).not.toMatch(/org|token|key/i)
    }
  })
  test("the organisation comes from the token; the key, the link address and payment notices never come back", async () => {
    const a = await connect(KEY_A)
    const b = await connect(KEY_B)
    const ra = (await call(a.access_token, "dpdp_get_context")).result.content[0].text as string
    const rb = (await call(b.access_token, "dpdp_get_context")).result.content[0].text as string
    expect(ra).toContain("Org A")
    expect(ra).not.toContain("Org B")
    expect(rb).toContain("Org B")
    expect(ra).not.toContain(KEY_A)
    expect(ra).not.toContain("PAYMENT")
    expect((await call(a.access_token, "dpdp_get_context", { org_id: "other" })).result.isError).toBe(true)
    for (const s of seen) expect(s.url).not.toContain(KEY_A)
  })
  test("a read connection cannot edit; drafts stay possible", async () => {
    const b = await connect(KEY_B)
    expect(b.scope).toBe("dpdp:read")
    expect((await call(b.access_token, "dpdp_suggest", { kind: "fix", title: "A title", body: "Some words here" })).error.code).toBe(-32602)
    expect((await call(b.access_token, "dpdp_add_note", { job_id: "j1", text: "x" })).error.code).toBe(-32602)
    expect((await call(b.access_token, "dpdp_draft_action", { verb: "MARK_DONE", job_id: "j1" })).result.isError).toBeUndefined()
    expect(seen.at(-1)!.url).toEndWith("/_/drafts")
  })
  test("not applicable is only ever a draft", async () => {
    const a = await connect()
    await call(a.access_token, "dpdp_draft_action", { verb: "MARK_NA", job_id: "j1", reason: "no staff" })
    expect(seen.at(-1)!.url).toEndWith("/_/drafts")
    for (const t of TOOLS.filter((t) => t.edit)) expect(JSON.stringify(t.call({ job_id: "j" }).body)).not.toContain("MARK_NA")
  })
  test("the draft steps are exactly the ones the database accepts", async () => {
    const sql = await Bun.file(new URL("../../../db/reference-migrations-from-compliance-tracker/0610_dpdp_wo013_ai_work_link.sql", import.meta.url)).text()
    const list = /function public\.dpdp__ai_level2_verbs\(\)[\s\S]*?array\[([^\]]*)\]/.exec(sql)![1]!
    const level2 = [...list.matchAll(/'([A-Z0-9_]+)'/g)].map((m) => m[1]!)
    expect([...DRAFT_VERBS].map(String).sort()).toEqual([...level2, "MARK_NA", "DRAFT"].sort())
  })
  test("bad arguments never reach the service", async () => {
    const a = await connect()
    const before = seen.length
    for (const [name, args] of [
      ["dpdp_get_job", { job_id: "../context" }],
      ["dpdp_get_law", { code: ".." }],
      ["dpdp_report", { kind: "everything" }],
      ["dpdp_set_due_date", { job_id: "j1", due_on: "tomorrow" }],
      ["dpdp_list_jobs", { part: 9 }],
      ["dpdp_list_jobs", { __proto__x: 1 }],
    ] as const) {
      expect((await call(a.access_token, name, args)).result.isError).toBe(true)
    }
    expect(seen.length).toBe(before)
  })
  test("read-only switch and daily change limit", async () => {
    const a = await connect()
    deps.env.MCP_WRITES_OFF = "1"
    expect((await call(a.access_token, "dpdp_add_note", { job_id: "j1", text: "x" })).error.code).toBe(-32602)
    deps.env.MCP_WRITES_OFF = undefined
    for (let i = 0; i < 100; i++) expect((await call(a.access_token, "dpdp_add_note", { job_id: "j1", text: "x" })).result.isError).toBeUndefined()
    expect((await call(a.access_token, "dpdp_add_note", { job_id: "j1", text: "x" })).result.isError).toBe(true)
  })
  test("per-connection rate limit", async () => {
    const a = await connect()
    let last = 200
    for (let i = 0; i < 121; i++) last = (await rpc(a.access_token, "ping")).status
    expect(last).toBe(429)
  })
  test("too many registrations from one address are refused", async () => {
    let last = 201
    for (let i = 0; i < 601; i++) last = (await handleOauth(deps, jsonPost("/oauth/register", { redirect_uris: [CALLBACK] }), "register")).status
    expect(last).toBe(429)
  })
  test("bad token requests are limited without blocking other people's valid ones from the same address", async () => {
    const c = await connect()
    let last = 400
    for (let i = 0; i < 61; i++) last = (await refresh(c.clientId, "x".repeat(40))).status
    expect(last).toBe(429)
    expect((await refresh(c.clientId, c.refresh_token)).status).toBe(200)
  })
  test("one connection cannot use up another's token allowance", async () => {
    const a = await connect(KEY_A)
    const b = await connect(KEY_B)
    let last = 200
    for (let i = 0; i < 31; i++) last = (await refresh(a.clientId, a.refresh_token)).status
    expect(last).toBe(429)
    expect((await refresh(b.clientId, b.refresh_token)).status).toBe(200)
  })
  test("the plan register is not offered", async () => {
    const a = await connect()
    const before = seen.length
    expect((await call(a.access_token, "dpdp_get_register", { kind: "plan" })).result.isError).toBe(true)
    expect(seen.length).toBe(before)
  })
})

describe("the Allow page", () => {
  const client = (calls: [string, Json][]) => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push([fn, args])
      return { data: fn === "dpdp_ai_link_create" ? { linkId: "l1", token: KEY_A } : { ok: true }, error: null }
    },
  }) as unknown as DpdpClient

  test("makes a 30-day link with addresses hidden at the chosen level", async () => {
    const calls: [string, Json][] = []
    const to = await allow(client(calls), "r".repeat(30), "o1", false, async () => ({ ok: true, data: { redirect: "https://claude.ai/cb?code=1" } }))
    expect(to).toContain("code=1")
    expect(calls).toEqual([["dpdp_ai_link_create", { p_level: 0, p_hide_emails: true, p_days: 30, p_label: "Claude connector", p_org_id: "o1" }]])
  })
  test("a refusal switches the new link off again", async () => {
    const calls: [string, Json][] = []
    await expect(allow(client(calls), "r".repeat(30), "o1", true, async () => ({ ok: false, data: {} }))).rejects.toThrow()
    expect(calls.at(-1)).toEqual(["dpdp_ai_link_revoke", { p_id: "l1" }])
  })
  test("knows who is signed in", async () => {
    const who = (session: unknown) => ({ auth: { getSession: async () => ({ data: { session } }) } }) as unknown as DpdpClient
    expect(await signedInEmail(who({ user: { email: "person@example.com" } }))).toBe("person@example.com")
    expect(await signedInEmail(who(null))).toBeNull()
  })
  test("setup link and request fragment", () => {
    expect(addToClaudeUrl(ORIGIN)).toContain(encodeURIComponent(`${ORIGIN}/mcp`))
    expect(requestFromHash("#req=" + "a".repeat(40))).toBe("a".repeat(40))
    expect(requestFromHash("#draft=1")).toBeNull()
  })
})
