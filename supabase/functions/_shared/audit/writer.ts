// DPDP audit trail -- the one writer every Edge Function uses (owner spec 2026-10-06, items 1 and 9). PURE apart from the injected `rpc`.
//
// `rpc` is whatever calls a Postgres function by name (the Edge Functions pass their service-role client; tests pass a fake). A write NEVER throws into the caller:
// the audit trail must not take down the product it watches, so a failure comes back as { ok: false } and the caller counts it (the daily job reports the counters;
// database-side faults are in dpdp.audit_failure). Reading the SEAL KEY failing is the one thing that is not swallowed silently: it is returned as error "no_key"
// so a mis-set secret is loud in the logs rather than looking like a quiet outage.
import { type KeyRing } from "./seal.ts"
import { type AuditInput, buildContent } from "./event.ts"

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>
export type AppendResult = { ok: true; id: string; seq: number; rowHash: string } | { ok: false; error: string }

export type Writer = {
  append(input: AuditInput, opts?: { aiCallId?: string | null; refHash?: string | null }): Promise<AppendResult>
  stats: { written: number; failed: number }
}

export function makeWriter(rpc: Rpc, ring: () => Promise<KeyRing>, now: () => number = Date.now): Writer {
  const stats = { written: 0, failed: 0 }
  // A failed write is also counted in the database (dpdp_audit_note_failure). Only a short code is sent, never a value. Best effort: the caller's
  // result does not depend on it.
  const noteFailure = async (error: string): Promise<void> => {
    try { await rpc("dpdp_audit_note_failure", { p_source: "edge_function", p_error: error }) } catch { /* the caller still gets the failure */ }
  }
  return {
    stats,
    async append(input, opts = {}) {
      let built
      try {
        built = await buildContent(await ring(), input, now())
      } catch (e) {
        stats.failed++
        const error = e instanceof Error && /seal[_ ]key/i.test(e.message) ? "no_key" : "build_failed"
        await noteFailure(error)
        return { ok: false, error }
      }
      try {
        const { data, error } = await rpc("dpdp_audit_append", { p_content: built.canonical, p_ai_call_id: opts.aiCallId ?? input.aiCallId ?? null, p_ref_hash: opts.refHash ?? input.refHash ?? null })
        if (error) { stats.failed++; const code = error.code ?? "db_error"; await noteFailure(code); return { ok: false, error: code } }
        const r = data as { id: string; seq: number; rowHash: string }
        stats.written++
        return { ok: true, id: r.id, seq: Number(r.seq), rowHash: r.rowHash }
      } catch {
        stats.failed++
        await noteFailure("rpc_failed")
        return { ok: false, error: "rpc_failed" }
      }
    },
  }
}

/**
 * May the forwarded x-dpdp-client-* headers of this request be believed? The Pages functions prove who they are with the shared
 * secret DPDP_VISIT_PROXY_KEY (x-dpdp-proxy-key); a direct caller cannot. While no secret of 16 characters or more is set, the
 * headers are believed as before, so nothing changes until the owner sets it on both sides.
 */
export function proxyTrusted(h: { get(n: string): string | null }, key: string): boolean {
  if (key.length < 16) return true
  const presented = h.get("x-dpdp-proxy-key") ?? ""
  if (presented.length !== key.length) return false
  let d = 0
  for (let i = 0; i < key.length; i++) d |= presented.charCodeAt(i) ^ key.charCodeAt(i)
  return d === 0
}

/** The caller's network facts from the request headers: the address Cloudflare / the gateway saw, never one the body claims. */
export function netFromHeaders(h: { get(n: string): string | null }, trustProxyHeaders = true): { ip: string | null; country: string | null; asn: string | null; userAgent: string | null } {
  const fwd = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null
  return {
    // The Pages proxy forwards the address it saw as x-dpdp-client-ip (WO-DPDP-013); a direct call has Cloudflare's own header or the first forwarded hop.
    ip: (trustProxyHeaders ? h.get("x-dpdp-client-ip") : null) || h.get("cf-connecting-ip") || fwd || h.get("x-real-ip") || null,
    country: ((trustProxyHeaders ? h.get("x-dpdp-client-country") : null) || h.get("cf-ipcountry") || "").slice(0, 2).toUpperCase() || null,
    asn: (trustProxyHeaders ? h.get("x-dpdp-client-asn") : null) || null,
    userAgent: h.get("user-agent"),
  }
}
