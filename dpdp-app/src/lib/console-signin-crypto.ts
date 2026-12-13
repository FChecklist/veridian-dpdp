// Sign-in hashing and randomness for the live wiring (P07). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINCRYPTO. Date: 2026-12-13.
// Plain English: HMAC-SHA-256 with a SERVER SECRET for every stored hash (token hashes, hashed actors, hashed IP keys). A plain
// SHA-256 is not used: an IPv4 address or an e-mail address can be reversed from an unsalted hash by trying every candidate.
// The secret is read by name (DPDP_SIGNIN_HASH_SECRET) and never logged or stored. Also: a 256-bit random token and a random id.
// Web Crypto is used throughout (available on Cloudflare Pages Functions and in Bun).

/** HMAC-SHA-256 of `message` under `secret`, as lowercase hex. An empty secret is refused. The minimum length is enforced by liveRouteDepsFromEnv. */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  if (typeof secret !== "string" || secret.length === 0) throw new Error("hash secret missing")
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message))
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** A 256-bit random token, base64url-encoded (43 characters). Never stored: only its hash is. */
export function randomToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  let bin = ""
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function randomId(): string {
  return crypto.randomUUID()
}
