// Sign-in request guard tests (P07): only JSON bodies are read (SW-3).
import { describe, expect, test } from "bun:test"
import { isJsonContentType } from "./console-signin-request-guard"

describe("content type guard (SW-3)", () => {
  test("application/json, with or without a charset, is accepted (any case)", () => {
    expect(isJsonContentType("application/json")).toBe(true)
    expect(isJsonContentType("application/json; charset=utf-8")).toBe(true)
    expect(isJsonContentType("Application/JSON")).toBe(true)
  })
  test("a form post or plain text is refused, so a cross-site form cannot trigger a mail", () => {
    expect(isJsonContentType("text/plain")).toBe(false)
    expect(isJsonContentType("application/x-www-form-urlencoded")).toBe(false)
    expect(isJsonContentType("multipart/form-data; boundary=x")).toBe(false)
  })
  test("a missing content type is refused", () => {
    expect(isJsonContentType(null)).toBe(false)
    expect(isJsonContentType("")).toBe(false)
  })
  test("a look-alike media type is refused", () => {
    expect(isJsonContentType("application/jsonx")).toBe(false)
    expect(isJsonContentType("text/plain;application/json")).toBe(false)
  })
})
