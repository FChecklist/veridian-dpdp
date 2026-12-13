// Sign-in hashing and randomness for the live wiring (P07). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINCRYPTO. Date: 2026-12-13.
// Plain English: SHA-256 (hex) for stored token hashes and hashed actors, a 256-bit random token for the link, and a random
// id. Uses the platform's Web Crypto (available on Cloudflare Pages Functions and in Bun). Nothing is stored here.
export async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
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
