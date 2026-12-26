// Project: DPDP  Version: unreleased  Date: 2026-12-26
// Purpose: the AI link service accepts its key in a request header for server-to-server callers; old addresses are unchanged.
import { describe, expect, test } from "bun:test"
import { parseRoute, relativePathOf } from "../../../supabase/functions/dpdp-ai-link/router"

const KEY = "a".repeat(64)
const BASE = "/functions/v1/dpdp-ai-link"

describe("AI link key in a header", () => {
  test("`_` in the address takes the key from the header", () => {
    expect(parseRoute(`${BASE}/_/jobs`, KEY)).toEqual({ token: KEY, route: { kind: "jobs" } })
    expect(parseRoute(`${BASE}/_/jobs/j1`, KEY)).toEqual({ token: KEY, route: { kind: "job", id: "j1" } })
  })
  test("`_` with no header, or a malformed one, is refused", () => {
    expect(parseRoute(`${BASE}/_/jobs`)).toHaveProperty("error", 404)
    expect(parseRoute(`${BASE}/_/jobs`, "short")).toHaveProperty("error", 404)
    expect(parseRoute(`${BASE}/_/jobs`, `${KEY}/x`)).toHaveProperty("error", 404)
  })
  test("an address that carries its own key ignores the header", () => {
    const other = "b".repeat(64)
    expect(parseRoute(`${BASE}/${KEY}/context`, other)).toEqual({ token: KEY, route: { kind: "context" } })
  })
  test("the call log path holds no key", () => {
    expect(relativePathOf(`${BASE}/_/jobs`)).toBe("/jobs")
  })
})
