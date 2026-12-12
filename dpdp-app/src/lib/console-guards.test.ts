// Console sign-in GUARDS (P07): per-IP and global request limits, and recipient authorisation.
// Design values below are PROPOSED for this release (owner delegated recommended options; see
// projects/P07/NEXT_ACTIONS.md). Tests first. Pure rules: the server supplies the counts and times.
import { describe, expect, test } from "bun:test"
import { checkIpRequest, checkGlobalRequest, isAuthorisedRecipient, IP_REQUEST_LIMIT, GLOBAL_REQUEST_LIMIT, GUARD_WINDOW_MS } from "./console-guards"



describe("per-IP request limit", () => {
  test("allows requests under the limit and refuses at the limit", () => {
    const under = Array.from({ length: IP_REQUEST_LIMIT - 1 }, (_, i) => 1000 + i)
    expect(checkIpRequest(under, 10_000)).toEqual({ ok: true })
    const at = Array.from({ length: IP_REQUEST_LIMIT }, (_, i) => 1000 + i)
    expect(checkIpRequest(at, 10_000)).toEqual({ ok: false, reason: "ip_rate_limited" })
  })
  test("old requests fall out of the window", () => {
    const old = Array.from({ length: IP_REQUEST_LIMIT }, () => 0)
    expect(checkIpRequest(old, GUARD_WINDOW_MS + 1)).toEqual({ ok: true })
  })
  test("a bad clock is refused, never allowed", () => {
    expect(checkIpRequest([], NaN).ok).toBe(false)
  })
})

describe("global request limit", () => {
  test("refuses once the whole service is over its ceiling in the window", () => {
    const at = Array.from({ length: GLOBAL_REQUEST_LIMIT }, (_, i) => 5000 + i)
    expect(checkGlobalRequest(at, 10_000)).toEqual({ ok: false, reason: "global_rate_limited" })
    expect(checkGlobalRequest(at.slice(1), 10_000)).toEqual({ ok: true })
  })
  test("the global ceiling is above the per-IP ceiling", () => {
    expect(GLOBAL_REQUEST_LIMIT).toBeGreaterThan(IP_REQUEST_LIMIT)
  })
  test("a bad clock is refused", () => {
    expect(checkGlobalRequest([], Infinity).ok).toBe(false)
  })
})

describe("recipient authorisation (default deny)", () => {
  const registered = new Set(["owner@example.com", "officer@example.com"])
  test("a registered console user receives a link", () => {
    expect(isAuthorisedRecipient("Owner@Example.com", registered)).toBe(true)
  })
  test("an unregistered address is refused, even if it is well formed", () => {
    expect(isAuthorisedRecipient("stranger@example.com", registered)).toBe(false)
  })
  test("a plus-tag of a registered user is NOT authorised (exact match only)", () => {
    expect(isAuthorisedRecipient("owner+x@example.com", registered)).toBe(false)
  })
  test("an empty list authorises nobody", () => {
    expect(isAuthorisedRecipient("owner@example.com", new Set())).toBe(false)
  })
  test("a non-string is refused", () => {
    expect(isAuthorisedRecipient(undefined, registered)).toBe(false)
  })
})



// Hardening (audit A on the first head): bad inputs refuse, a wrong clock fails closed, recipients are exact ASCII.
describe("hardening", () => {
  test("a non-array request list is refused, never thrown", () => {
    expect(checkIpRequest("oops" as never, 1000)).toEqual({ ok: false, reason: "bad_input" })
    expect(checkGlobalRequest(null as never, 1000)).toEqual({ ok: false, reason: "bad_input" })
  })
  test("a non-Set registered list authorises nobody, and never throws", () => {
    expect(isAuthorisedRecipient("owner@example.com", null as never)).toBe(false)
  })
  test("a request stamped in the future still counts (fails closed on a wrong clock)", () => {
    const future = Array.from({ length: IP_REQUEST_LIMIT }, () => 10_000 + GUARD_WINDOW_MS)
    expect(checkIpRequest(future, 10_000)).toEqual({ ok: false, reason: "ip_rate_limited" })
  })
  test("a request exactly at the window edge still counts, one millisecond past does not", () => {
    const edge = Array.from({ length: IP_REQUEST_LIMIT }, () => 0)
    expect(checkIpRequest(edge, GUARD_WINDOW_MS).ok).toBe(false)
    expect(checkIpRequest(edge, GUARD_WINDOW_MS + 1).ok).toBe(true)
  })
  test("a whitespace-padded address is authorised after trimming", () => {
    expect(isAuthorisedRecipient("  owner@example.com ", new Set(["owner@example.com"]))).toBe(true)
  })
  test("a registered entry with mixed case still matches", () => {
    expect(isAuthorisedRecipient("owner@example.com", new Set(["Owner@Example.com"]))).toBe(true)
  })
  test("a lookalike (Kelvin sign) address is refused: recipients must be plain ASCII", () => {
    expect(isAuthorisedRecipient("\u212Aumar@example.com", new Set(["kumar@example.com"]))).toBe(false)
  })
})

describe("hardening round 2 (audits A and B on 3fbf8a2)", () => {
  test("a Kelvin-sign look-alike in the DOMAIN is refused too", () => {
    expect(isAuthorisedRecipient("owner@\u212Aumar.com", new Set(["owner@kumar.com"]))).toBe(false)
  })
  test("a registered entry with a Kelvin sign never matches a plain address", () => {
    expect(isAuthorisedRecipient("kumar@example.com", new Set(["\u212Aumar@example.com"]))).toBe(false)
  })
  test("timestamps that are not numbers are refused, never silently dropped (fail closed)", () => {
    expect(checkIpRequest(["5000" as never], 10_000)).toEqual({ ok: false, reason: "bad_input" })
    expect(checkGlobalRequest([new Date(5000) as never], 10_000)).toEqual({ ok: false, reason: "bad_input" })
    expect(checkIpRequest([null as never], 10_000)).toEqual({ ok: false, reason: "bad_input" })
  })
})
