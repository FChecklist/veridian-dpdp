// Console sign-in SCREEN states (P07 module 1, screens part). Tests first.
// A pure view-model: it turns a service result into the message and next step a screen shows.
// Messages are GENERIC where the difference would reveal whether an address is locked or known.
import { describe, expect, test } from "bun:test"
import { signInRequestView, signInUseView } from "./console-signin-view"

describe("request a link: what the screen says", () => {
  test("success tells the person to check mail and says the link lasts 15 minutes", () => {
    const v = signInRequestView({ ok: true })
    expect(v.tone).toBe("info")
    expect(v.message).toContain("check your e-mail")
    expect(v.message).toContain("15 minutes")
    expect(v.canRetry).toBe(false)
  })
  test("a badly formed address asks for a valid one (format only, no hint about accounts)", () => {
    const v = signInRequestView({ ok: false, reason: "invalid_address" })
    expect(v.tone).toBe("error")
    expect(v.message).toBe("Enter a valid e-mail address.")
    expect(v.canRetry).toBe(true)
  })
  test("locked and rate-limited give the SAME generic message (no oracle for account state)", () => {
    const locked = signInRequestView({ ok: false, reason: "locked" })
    const limited = signInRequestView({ ok: false, reason: "rate_limited" })
    expect(locked.message).toBe(limited.message)
    expect(locked.message).toContain("try again in 15 minutes")
  })
  test("per-network and service-wide limits say try later", () => {
    expect(signInRequestView({ ok: false, reason: "ip_rate_limited" }).message).toBe("Too many requests. Please try again later.")
    expect(signInRequestView({ ok: false, reason: "global_rate_limited" }).message).toBe("Too many requests. Please try again later.")
  })
  test("an unknown reason gets a safe default, never the raw reason text", () => {
    const v = signInRequestView({ ok: false, reason: "something_new" })
    expect(v.message).toBe("We could not send a link right now. Please try again later.")
    expect(v.message).not.toContain("something_new")
  })
})

describe("use a link: what the screen says", () => {
  test("a good link signs the person in", () => {
    const v = signInUseView({ ok: true, address: "owner@example.com" })
    expect(v.tone).toBe("info")
    expect(v.signedIn).toBe(true)
    expect(v.message).not.toContain("owner@example.com")
  })
  test("used, expired and unknown links all say ask for a new one (same message)", () => {
    const used = signInUseView({ ok: false, reason: "already_used" })
    const expired = signInUseView({ ok: false, reason: "expired" })
    const unknown = signInUseView({ ok: false, reason: "unknown" })
    expect(used.message).toBe(expired.message)
    expect(expired.message).toBe(unknown.message)
    expect(used.message).toContain("Ask for a new one")
    expect(used.signedIn).toBe(false)
  })
  test("a locked address in use gives the same generic message as a request", () => {
    expect(signInUseView({ ok: false, reason: "locked" }).message).toBe(signInRequestView({ ok: false, reason: "locked" }).message)
  })
})
