// Sign-in hashing and randomness (P07). Tests first.
import { describe, expect, test } from "bun:test"
import { randomId, randomToken, sha256Hex } from "./console-signin-crypto"

describe("sha256Hex", () => {
  test("the standard test vector for \"abc\"", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
  })
  test("the empty string", async () => {
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
  })
})

describe("randomness", () => {
  test("a token is 43 url-safe characters and differs each time", () => {
    const a = randomToken()
    const b = randomToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(a).not.toBe(b)
  })
  test("an id is a UUID and differs each time", () => {
    const a = randomId()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(a).not.toBe(randomId())
  })
})
