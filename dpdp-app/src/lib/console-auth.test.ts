// Console sign-in rules (P07 module 1, DEC-P07-003). Tests first.
// Rules: email magic link only; roles admin / officer / viewer; deny by default;
// link expires, is single use and is rate limited; failed sign-ins lock for a while.
import { describe, expect, test } from "bun:test"
import {
  ROLES,
  can,
  checkLinkRequest,
  checkLinkUse,
  checkSignInFailures,
  LINK_TTL_MS,
  LINK_REQUEST_LIMIT,
  LINK_REQUEST_WINDOW_MS,
  SIGNIN_FAILURE_LIMIT,
  SIGNIN_LOCK_MS,
  auditEvent,
  normaliseAddress,
  rateLimitKey,
} from "./console-auth"

const MIN = 60_000

describe("roles and permissions (steps 9, 13, 14, 15)", () => {
  test("the role set is exactly admin, officer, viewer", () => {
    expect([...ROLES]).toEqual(["admin", "officer", "viewer"])
  })
  test("admin may manage users and settings and run the work", () => {
    expect(can("admin", "manage_users")).toBe(true)
    expect(can("admin", "manage_settings")).toBe(true)
    expect(can("admin", "run_work")).toBe(true)
  })
  test("officer runs the work but cannot manage users or settings", () => {
    expect(can("officer", "run_work")).toBe(true)
    expect(can("officer", "manage_users")).toBe(false)
    expect(can("officer", "manage_settings")).toBe(false)
  })
  test("viewer reads only", () => {
    expect(can("viewer", "read")).toBe(true)
    expect(can("viewer", "run_work")).toBe(false)
    expect(can("viewer", "manage_users")).toBe(false)
  })
  test("prototype keys are refused, never thrown (audit A blocker)", () => {
    for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(() => can("admin", k)).not.toThrow()
      expect(can("admin", k)).toBe(false)
    }
  })
  test("a non-string role is refused", () => {
    expect(can(undefined as never, "read")).toBe(false)
    expect(can(null as never, "read")).toBe(false)
  })
  test("deny by default: unknown role or unknown action is refused", () => {
    expect(can("superuser", "read")).toBe(false)
    expect(can("admin", "delete_everything")).toBe(false)
    expect(can("", "read")).toBe(false)
  })
})

describe("magic link (steps 3, 5, 6)", () => {
  test("a fresh link is valid until it expires", () => {
    const sent = 1_000_000
    const link = { issuedAt: sent, used: false }
    expect(checkLinkUse(link, sent + 1000)).toEqual({ ok: true })
    expect(checkLinkUse(link, sent + LINK_TTL_MS + 1)).toEqual({ ok: false, reason: "expired" })
  })
  test("a link whose used flag is missing is refused, never treated as unused (audit A)", () => {
    expect(checkLinkUse({ issuedAt: 0, used: undefined } as never, 1000)).toEqual({ ok: false, reason: "already_used" })
    expect(checkLinkUse({ issuedAt: 0, used: null } as never, 1000)).toEqual({ ok: false, reason: "already_used" })
  })
  test("a link works once only", () => {
    const link = { issuedAt: 0, used: true }
    expect(checkLinkUse(link, 1000)).toEqual({ ok: false, reason: "already_used" })
  })
  test("link lifetime is short (15 minutes)", () => {
    expect(LINK_TTL_MS).toBe(15 * MIN)
  })
  test("link requests are rate limited per address", () => {
    const now = 10 * MIN
    const earlier = Array.from({ length: LINK_REQUEST_LIMIT }, (_, i) => now - (i + 1) * 1000)
    expect(checkLinkRequest(earlier, now)).toEqual({ ok: false, reason: "rate_limited" })
    expect(checkLinkRequest(earlier.slice(1), now)).toEqual({ ok: true })
  })
  test("old link requests fall out of the window", () => {
    const now = 100 * MIN
    const old = Array.from({ length: LINK_REQUEST_LIMIT }, () => now - LINK_REQUEST_WINDOW_MS - 1)
    expect(checkLinkRequest(old, now)).toEqual({ ok: true })
  })
})

describe("failed sign-ins (steps 7, 10)", () => {
  test("below the limit a sign-in is allowed", () => {
    const failures = Array.from({ length: SIGNIN_FAILURE_LIMIT - 1 }, (_, i) => i * 1000)
    expect(checkSignInFailures(failures, 60_000)).toEqual({ ok: true })
  })
  test("at the limit the address is locked for 15 minutes from the newest failure", () => {
    const failures = Array.from({ length: SIGNIN_FAILURE_LIMIT }, (_, i) => i * 1000)
    const newest = failures[failures.length - 1]
    expect(checkSignInFailures(failures, newest + SIGNIN_LOCK_MS - 1)).toEqual({ ok: false, reason: "locked" })
    expect(checkSignInFailures(failures, newest + SIGNIN_LOCK_MS + 1)).toEqual({ ok: true })
    expect(SIGNIN_LOCK_MS).toBe(15 * MIN)
  })
  test("failures during the lock do NOT extend it (DEC-P07-005)", () => {
    const failures = [0, 1000, 2000, 3000, 4000, 5 * MIN]
    // The lock was tripped at 4 s, so it ends at 4 s + 15 min. The failure at 5 min is ignored.
    expect(checkSignInFailures(failures, 4000 + SIGNIN_LOCK_MS - 1)).toEqual({ ok: false, reason: "locked" })
    expect(checkSignInFailures(failures, 4000 + SIGNIN_LOCK_MS + 1)).toEqual({ ok: true })
  })
  test("the counter resets after the lock ends: a new burst locks again", () => {
    const first = [0, 1000, 2000, 3000, 4000]
    const lockEnd = 4000 + SIGNIN_LOCK_MS
    const second = [lockEnd + 1000, lockEnd + 2000, lockEnd + 3000, lockEnd + 4000, lockEnd + 5000]
    expect(checkSignInFailures([...first, ...second], lockEnd + 6000)).toEqual({ ok: false, reason: "locked" })
    expect(checkSignInFailures([...first, ...second], lockEnd + 5000 + SIGNIN_LOCK_MS + 1)).toEqual({ ok: true })
  })
  test("four failures in a row followed by a fifth after a long gap do not lock", () => {
    expect(checkSignInFailures([0, 1000, 2000, 3000, 20 * MIN], 20 * MIN + 1)).toEqual({ ok: true })
  })
})

describe("bad input fails closed (audit A majors)", () => {
  test("a missing or non-number clock is refused, never allowed", () => {
    expect(checkLinkUse({ issuedAt: 0, used: false }, NaN).ok).toBe(false)
    expect(checkLinkRequest([], NaN).ok).toBe(false)
    expect(checkSignInFailures([], NaN).ok).toBe(false)
  })
  test("a link issued in the future is refused", () => {
    expect(checkLinkUse({ issuedAt: 10 * MIN, used: false }, 5 * MIN)).toEqual({ ok: false, reason: "bad_time" })
  })
  test("request times stamped slightly ahead of the clock still count", () => {
    const now = 10 * MIN
    const ahead = Array.from({ length: LINK_REQUEST_LIMIT }, () => now + 2000)
    expect(checkLinkRequest(ahead, now).ok).toBe(false)
  })
  test("the window edge: a request exactly 15 minutes old still counts", () => {
    const now = 30 * MIN
    const edge = Array.from({ length: LINK_REQUEST_LIMIT }, () => now - LINK_REQUEST_WINDOW_MS)
    expect(checkLinkRequest(edge, now).ok).toBe(false)
  })
  test("a burst that starts exactly when the lock ends locks again (boundary)", () => {
    const lockEnd = 4000 + SIGNIN_LOCK_MS
    const burst = [lockEnd, lockEnd + 1000, lockEnd + 2000, lockEnd + 3000, lockEnd + 4000]
    expect(checkSignInFailures([0, 1000, 2000, 3000, 4000, ...burst], lockEnd + 4001)).toEqual({ ok: false, reason: "locked" })
  })
  test("out-of-order failure times give the same answer as sorted ones", () => {
    const sorted = [0, 1000, 2000, 3000, 4000]
    const shuffled = [3000, 0, 4000, 1000, 2000]
    expect(checkSignInFailures(shuffled, 4000 + SIGNIN_LOCK_MS - 1)).toEqual(checkSignInFailures(sorted, 4000 + SIGNIN_LOCK_MS - 1))
    expect(checkSignInFailures(shuffled, 4000 + SIGNIN_LOCK_MS + 1)).toEqual({ ok: true })
  })
  test("four failures at the exact lock-end instant do not lock (the counter restarts; killed by removing the reset)", () => {
    // Without the reset, the failure at 4000 ms (still 900000 ms back at the lock end) stays in the window,
    // so the four failures at lockEnd plus this one would make five and lock. With the reset they do not.
    const lockEnd = 4000 + SIGNIN_LOCK_MS
    expect(checkSignInFailures([0, 1000, 2000, 3000, 4000, lockEnd, lockEnd, lockEnd, lockEnd], lockEnd + 1)).toEqual({ ok: true })
  })
  test("duplicate timestamps count as separate failures", () => {
    expect(checkSignInFailures([5000, 5000, 5000, 5000, 5000], 5000 + SIGNIN_LOCK_MS - 1)).toEqual({ ok: false, reason: "locked" })
  })
  test("a+1 and a+2 share one rate-limit key, so aliases cannot dodge the limit (DEC-P07-005)", () => {
    expect(rateLimitKey("a+1@example.com")).toBe(rateLimitKey("a+2@example.com"))
    expect(rateLimitKey("a+2@example.com")).toBe("a@example.com")
  })
  test("rate-limit key drops the plus-tag: aliases share one bucket (DEC-P07-005)", () => {
    expect(rateLimitKey("A+news@Example.com")).toBe("a@example.com")
    expect(rateLimitKey("a+1@example.com")).toBe("a@example.com")
    expect(rateLimitKey("a@example.com")).toBe("a@example.com")
  })
  test("the sent link still goes to the exact address typed (not the key)", () => {
    expect(normaliseAddress("A+news@Example.com")).toBe("a+news@example.com")
  })
  test("address is normalised: case and spaces give one bucket", () => {
    expect(normaliseAddress("  A@Example.COM ")).toBe("a@example.com")
  })
})

describe("audit events (step 19: no secrets in logs)", () => {
  test("an event records who, what and when, and never the link token", () => {
    const e = auditEvent({ kind: "signin_link_sent", actor: "user-42", at: 123, token: "SECRET-TOKEN" } as never)
    expect(e.kind).toBe("signin_link_sent")
    expect(e.actor).toBe("user-42")
    expect(JSON.stringify(e)).not.toContain("SECRET-TOKEN")
  })
})
