// Sign-in hashing and randomness (P07). Tests first.
import { describe, expect, test } from "bun:test"
import { hmacSha256Hex, randomId, randomToken } from "./console-signin-crypto"

describe("hmacSha256Hex", () => {
  test("the standard HMAC-SHA-256 test vector (key \"key\", the quick brown fox)", async () => {
    expect(await hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog")).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    )
  })
  test("a different secret gives a different hash for the same input", async () => {
    const a = await hmacSha256Hex("a-long-server-secret-1", "owner@example.com")
    const b = await hmacSha256Hex("a-long-server-secret-2", "owner@example.com")
    expect(a).not.toBe(b)
  })
  test("a missing or short secret is refused (fail closed)", async () => {
    await expect(hmacSha256Hex("", "x")).rejects.toThrow()
    await expect(hmacSha256Hex("short", "x")).rejects.toThrow()
  })
})

describe("randomness", () => {
  test("a token is 43 url-safe characters and differs each time", () => {
    const a = randomToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(a).not.toBe(randomToken())
  })
  test("an id is a UUID and differs each time", () => {
    const a = randomId()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(a).not.toBe(randomId())
  })
})
