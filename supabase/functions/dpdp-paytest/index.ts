// Project DPDP, v0.6.1, CHG-DPDP-20261227-001, 27 Dec 2026.
// Purpose: temporary Edge Function for the platform owner's ₹1 / US$ 1 payment test (POST /quote, /start, /confirm).
// The rules are in logic.ts; this file only wires them to Supabase and Moneypenny.
//
// DEPLOY: verify_jwt FALSE (as dpdp-pay; the function checks the caller itself: the database must accept them as the platform owner).
// SECRETS (set by the Owner, never in this repo, never logged): MNP_URL, MNP_KEY_ID, MNP_KEY_SECRET, PAYTEST_ENABLED ("1" = on).
// Platform-injected: SUPABASE_URL, SUPABASE_ANON_KEY. No database migration.
import { createClient } from "npm:@supabase/supabase-js@2"
import { corsHeadersFor } from "../dpdp-pay/logic.ts"
import { type Deps, handle, readLimited } from "./logic.ts"
import { mnpClient } from "./mnp.ts"

const env = (k: string): string => Deno.env.get(k) ?? ""

const owner: Deps["owner"] = async (authHeader) => {
  const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authHeader } } })
  const { data, error } = await sb.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""))
  const email = data?.user?.email
  if (error || !email) return { ok: false, status: 401 }
  // The existing owner-only report is used as the owner check: the database refuses everyone else (code 42501). Its contents are not used.
  const check = await sb.rpc("dpdp_owner_ledger", { p_month: null })
  if (check.error) return { ok: false, status: check.error.code === "42501" ? 403 : 500 }
  return { ok: true, email }
}

Deno.serve(async (req: Request) => {
  const cors = corsHeadersFor(req.headers.get("origin"), ["https://dpdp.veridian-aios.com", "https://app.veridian-aios.com"])
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } })
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })
  if (req.method !== "POST") return json(405, { error: "POST only" })
  const raw = await readLimited(req, 4096)
  if (raw === null) return json(413, { error: "Request too large" })
  let body: unknown = null
  try { body = JSON.parse(raw) } catch { /* handled as an empty request */ }
  const cfg = { url: env("MNP_URL"), keyId: env("MNP_KEY_ID"), secret: env("MNP_KEY_SECRET") }
  const path = new URL(req.url).pathname.replace(/\/+$/, "").split("/").pop() ?? ""
  const a = await handle(path, req.headers.get("authorization") ?? "", body, {
    enabled: env("PAYTEST_ENABLED") === "1",
    mnp: cfg.url && cfg.keyId && cfg.secret ? mnpClient(cfg) : null,
    owner,
  })
  return json(a.status, a.body)
})
