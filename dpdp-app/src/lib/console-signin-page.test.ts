// Console sign-in PAGE model (P07 PR 1). Tests first.
// The page is behind a flag that defaults OFF. While off, it shows nothing and makes no request.
// No route mounts it (see SignInPage.tsx). The text comes from the screen view-model (console-signin-view.ts).
import { describe, expect, test } from "bun:test"
import { CONSOLE_SIGNIN_ENABLED, signInPageModel } from "./console-signin-page"

describe("sign-in page flag", () => {
  test("the flag defaults OFF in the shipped code", () => {
    expect(CONSOLE_SIGNIN_ENABLED).toBe(false)
  })
  test("while off, the page shows nothing and asks for nothing", () => {
    const m = signInPageModel({ enabled: false, phase: "request", result: null })
    expect(m.visible).toBe(false)
    expect(m.message).toBe("")
    expect(m.canSubmit).toBe(false)
  })
})

describe("sign-in page when enabled", () => {
  test("the request phase can submit before any result", () => {
    const m = signInPageModel({ enabled: true, phase: "request", result: null })
    expect(m.visible).toBe(true)
    expect(m.canSubmit).toBe(true)
    expect(m.message).toBe("")
  })
  test("a successful request shows the check-your-e-mail message", () => {
    const m = signInPageModel({ enabled: true, phase: "request", result: { ok: true } })
    expect(m.message).toContain("check your e-mail")
    expect(m.tone).toBe("info")
  })
  test("a locked request shows the generic message (no account-state leak)", () => {
    const m = signInPageModel({ enabled: true, phase: "request", result: { ok: false, reason: "locked" } })
    expect(m.message).toContain("try again in 15 minutes")
    expect(m.tone).toBe("error")
  })
  test("the use phase shows signed-in only on a real success", () => {
    const ok = signInPageModel({ enabled: true, phase: "use", result: { ok: true, address: "a@example.com" } })
    expect(ok.message).toBe("You are signed in.")
    const bad = signInPageModel({ enabled: true, phase: "use", result: { ok: false, reason: "expired" } })
    expect(bad.message).toBe("This link cannot be used. Ask for a new one.")
    expect(bad.message).not.toContain("signed in")
  })
  test("a malformed result never shows signed in", () => {
    const m = signInPageModel({ enabled: true, phase: "use", result: { ok: "true" } as never })
    expect(m.message).not.toBe("You are signed in.")
  })
})
