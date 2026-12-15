// Console sign-in MOUNT helpers (P07 mounting PR, DEC-P07-003). Project P07 (unreleased; the version is set at release).
// Plain English: the two sign-in Pages Functions (request, use) read everything through this file.
// - The flag is the shipped constant in console-signin-route.ts (OFF). While it is OFF, both functions answer 404
//   and do not read the request body or touch any database or mail code.
// - While it is ON but the live wiring is not configured, they answer 503 with the neutral message (fail closed).
// - The live wiring (database client, mail sender, registered list) is a LATER, owner-approved change. It is
//   deliberately NOT here. Database state: 0001 and 0002 applied 13 Dec 2026 (DEC-P07-011); 0003 (prune) not applied.
import { CONSOLE_SIGNIN_ROUTE_ENABLED, SAFE_DEFAULT_MESSAGE, switchIsOn, type RouteDeps } from "../../../src/lib/console-signin-route"
import { isJsonContentType } from "../../../src/lib/console-signin-request-guard"

export type WiringEnv = Record<string, unknown>

// Typed as boolean on purpose: the shipped value is false, and a literal type would make the checks below look unreachable to the compiler.
export const signinFlagOn: boolean = switchIsOn(CONSOLE_SIGNIN_ROUTE_ENABLED) // the Functions gate on the same switch function the routes use (V4)

export function notFound(): Response {
  return new Response(null, { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" } })
}

export function unconfigured(): Response {
  // Same neutral text as any other failure: nothing about the cause is revealed.
  return new Response(JSON.stringify({ message: SAFE_DEFAULT_MESSAGE }), {
    status: 503,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" },
  })
}

// Returns the live dependencies, or null. Null until the owner-approved live wiring lands: the route then fails closed.
export function liveDeps(env: WiringEnv): RouteDeps | null {
  // Nothing is wired yet, so the env is not read. Reading it here later is part of the owner-approved wiring change.
  void env
  return null
}

// The largest body the sign-in routes read. A sign-in request is one short address; anything bigger is not read.
export const MAX_BODY_BYTES = 2048

// Reads a JSON body without throwing; a bad or oversized body becomes null, which the route refuses with 400.
export async function readJson(request: Request): Promise<unknown> {
  try {
    // Refuse by the declared size first, so a large body is never read at all.
    const declared = Number(request.headers.get("content-length") ?? "0")
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null
    // The declared size can be missing or wrong, so the REAL bytes are counted while reading. The stream is cut off the
    // moment it passes the cap, so an oversized body is never held in memory.
    if (!request.body) return null
    const reader = request.body.getReader()
    const parts: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BODY_BYTES) {
        await reader.cancel()
        return null
      }
      parts.push(value)
    }
    const bytes = new Uint8Array(total)
    let at = 0
    for (const p of parts) {
      bytes.set(p, at)
      at += p.byteLength
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  } catch {
    return null
  }
}

// Answered before the body is read when the request is not JSON (SW-3). A cross-site form cannot send application/json
// without a preflight, so this refuses the form-post route to a mail.
export function unsupportedMediaType(): Response {
  return new Response(JSON.stringify({ message: SAFE_DEFAULT_MESSAGE }), {
    status: 415,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" },
  })
}

// The gate both sign-in Functions run BEFORE reading any body, in this fixed order (audit W): flag off = 404 (nothing is read);
// no live wiring = 503; a body that is not application/json = 415. Returns null when the request may go on to read the body.
// Kept as one pure function so the order is tested without a Pages runtime.
export function preBodyGate(flagOn: boolean, deps: unknown | null, contentType: string | null): Response | null {
  if (!flagOn) return notFound()
  if (deps === null) return unconfigured()
  if (!isJsonContentType(contentType)) return unsupportedMediaType()
  return null
}
