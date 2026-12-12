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
  test("at the limit the address is locked for the lock period", () => {
    const failures = Array.from({ length: SIGNIN_FAILURE_LIMIT }, (_, i) => i * 1000)
    const r = checkSignInFailures(failures, 60_000)
    expect(r.ok).toBe(false)
    expect(SIGNIN_LOCK_MS).toBe(15 * MIN)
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
