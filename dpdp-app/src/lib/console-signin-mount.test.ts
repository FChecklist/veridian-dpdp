// Console sign-in MOUNT tests (P07 mounting PR). Plain English: with the flag OFF, the two new routes must answer 404,
// must not read the body, and must not reach any live dependency. Tests first, then the mount.
import { describe, expect, test } from "bun:test"
import { onRequestPost as requestPost } from "../../functions/api/console/signin/request"
import { onRequestPost as usePost } from "../../functions/api/console/signin/use"
import { signinFlagOn, liveDeps } from "../../functions/api/console/_signin-wiring"

describe("console sign-in mount (flag OFF)", () => {
  test("the shipped flag is OFF", () => {
    expect(signinFlagOn).toBe(false)
  })
  test("request answers 404 and never reads the body", async () => {
    let bodyRead = false
    const request = new Request("https://example.test/api/console/signin/request", { method: "POST" })
    Object.defineProperty(request, "json", { value: async () => { bodyRead = true; return {} } })
    const res = await requestPost({ request, env: {}, waitUntil: () => {} })
    expect(res.status).toBe(404)
    expect(bodyRead).toBe(false)
  })
  test("use answers 404 and never reads the body", async () => {
    let bodyRead = false
    const request = new Request("https://example.test/api/console/signin/use", { method: "POST" })
    Object.defineProperty(request, "json", { value: async () => { bodyRead = true; return {} } })
    const res = await usePost({ request, env: {} })
    expect(res.status).toBe(404)
    expect(bodyRead).toBe(false)
  })
  test("with no live wiring the helper returns null, so an ON flag would fail closed (503)", () => {
    expect(liveDeps({})).toBeNull()
  })
})
