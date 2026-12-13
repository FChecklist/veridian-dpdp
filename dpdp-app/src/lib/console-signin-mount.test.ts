// Console sign-in MOUNT tests (P07 mounting PR), revised for audit W3 (N7). Plain English: with the flag OFF, the two routes
// answer 404, read NO part of the body (checked by a stream that records any pull), and do not read the live wiring. The order
// of the checks inside the two Functions is checked against their source, because a flag-on 415 cannot be reached while the
// flag is off.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { onRequestPost as requestPost } from "../../functions/api/console/signin/request"
import { onRequestPost as usePost } from "../../functions/api/console/signin/use"
import { signinFlagOn, liveDeps } from "../../functions/api/console/_signin-wiring"

// A POST whose body is a stream that records every pull. highWaterMark 0 means nothing is pulled until something reads the body.
function bodyWatchedRequest(url: string): { request: Request; pulled: () => boolean } {
  let pulled = false
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulled = true
        controller.enqueue(new TextEncoder().encode('{"address":"owner@example.com","token":"x"}'))
        controller.close()
      },
    },
    { highWaterMark: 0 },
  )
  const request = new Request(url, { method: "POST", body: stream, duplex: "half" } as RequestInit)
  return { request, pulled: () => pulled }
}

const source = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

describe("console sign-in mount (flag OFF)", () => {
  test("the shipped flag is OFF", () => {
    expect(signinFlagOn).toBe(false)
  })
  test("request answers 404 and reads no part of the body", async () => {
    const { request, pulled } = bodyWatchedRequest("https://example.test/api/console/signin/request")
    const res = await requestPost({ request, env: {}, waitUntil: () => {} })
    expect(res.status).toBe(404)
    expect(pulled()).toBe(false)
    expect(request.bodyUsed).toBe(false)
  })
  test("use answers 404 and reads no part of the body", async () => {
    const { request, pulled } = bodyWatchedRequest("https://example.test/api/console/signin/use")
    const res = await usePost({ request, env: {} })
    expect(res.status).toBe(404)
    expect(pulled()).toBe(false)
    expect(request.bodyUsed).toBe(false)
  })
  test("with no live wiring the helper returns null, so an ON flag would fail closed (503)", () => {
    expect(liveDeps({})).toBeNull()
  })
})

describe("the order of checks inside the two Functions (audit W3, N6 and N7)", () => {
  for (const file of ["request.ts", "use.ts"]) {
    test(`${file}: the flag is checked before the live wiring, and the JSON gate runs before the body is read`, () => {
      const src = source(`../../functions/api/console/signin/${file}`)
      const flag = src.indexOf("if (!signinFlagOn) return notFound()")
      const wiring = src.indexOf("liveDeps(ctx.env)")
      const gate = src.indexOf("preBodyGate(")
      const read = src.indexOf("readJson(ctx.request)")
      expect(flag).toBeGreaterThan(-1)
      expect(flag).toBeLessThan(wiring)
      expect(wiring).toBeLessThan(gate)
      expect(gate).toBeLessThan(read)
    })
  }
})
