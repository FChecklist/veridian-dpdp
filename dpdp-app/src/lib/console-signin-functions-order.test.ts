// The order of the checks before any body is read, for both sign-in Pages Functions (audit W). The shared gate is tested here;
// the two Functions call it first, in the same order, before reading a body.
import { describe, expect, test } from "bun:test"
import { preBodyGate } from "../../functions/api/console/_signin-wiring"

const deps = {} as unknown

describe("the pre-body gate order (both Functions)", () => {
  test("flag off answers 404 first, even with no wiring and a form post (nothing is read)", () => {
    expect(preBodyGate(false, null, "text/plain")?.status).toBe(404)
    expect(preBodyGate(false, deps, "text/plain")?.status).toBe(404)
  })
  test("flag on with no live wiring answers 503 before the content type is looked at", () => {
    expect(preBodyGate(true, null, "text/plain")?.status).toBe(503)
  })
  test("flag on and wired, but not JSON, answers 415 before any body is read", () => {
    const r = preBodyGate(true, deps, "application/x-www-form-urlencoded")
    expect(r?.status).toBe(415)
  })
  test("flag on, wired and JSON lets the request go on to read the body", () => {
    expect(preBodyGate(true, deps, "application/json; charset=utf-8")).toBeNull()
  })
  test("the 415 answer carries only the neutral message and no-store", async () => {
    const r = preBodyGate(true, deps, "text/plain") as Response
    expect(r.headers.get("cache-control")).toBe("no-store")
    const body = (await r.json()) as { message: string }
    expect(body.message).toBe("We could not send a link right now. Please try again later.")
  })
})
