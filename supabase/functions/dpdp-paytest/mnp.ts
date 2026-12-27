// Project DPDP, v0.6.1, CHG-DPDP-20261227-001, 27 Dec 2026.
// Purpose: signed calls to Moneypenny (the credit ledger) for the owner's ₹1 / US$ 1 payment test.
// Each call carries a signature made from the time, a one-time number, the method, the path, a hash of the body and the
// idempotency key, so Moneypenny can tell it came from this server and was not changed or repeated. The secret is never sent or logged.

export type MnpAnswer = { status: number; body: any }
export type MnpConfig = { url: string; keyId: string; secret: string }
export type MnpCall = (method: "GET" | "POST", path: string, body?: unknown) => Promise<MnpAnswer>

const te = new TextEncoder()
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, "0")).join("")
export const sha256Hex = async (s: string) => hex(await crypto.subtle.digest("SHA-256", te.encode(s)))
export function randomHex(bytes: number): string {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** The signature Moneypenny checks: HMAC-SHA256 over the six values, one per line, as hex. */
export async function sign(secret: string, parts: { ts: string; nonce: string; method: string; path: string; body: string; idem: string }): Promise<string> {
  const key = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const text = [parts.ts, parts.nonce, parts.method.toUpperCase(), parts.path, await sha256Hex(parts.body), parts.idem].join("\n")
  return hex(await crypto.subtle.sign("HMAC", key, te.encode(text)))
}

export function mnpClient(cfg: MnpConfig, doFetch: typeof fetch = fetch): MnpCall {
  return async (method, path, body) => {
    const text = method === "GET" ? "" : JSON.stringify(body ?? {})
    const ts = String(Date.now())
    const nonce = randomHex(12)
    const idem = method === "GET" ? "" : randomHex(24) // a fresh key each click, so an old answer is never replayed
    const signature = await sign(cfg.secret, { ts, nonce, method, path, body: text, idem })
    const res = await doFetch(cfg.url.replace(/\/+$/, "") + path, {
      method,
      signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json", "x-mnp-key": cfg.keyId, "x-mnp-timestamp": ts, "x-mnp-nonce": nonce, "x-mnp-signature": signature, ...(idem ? { "idempotency-key": idem } : {}) },
      ...(method === "GET" ? {} : { body: text }),
    })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
}
