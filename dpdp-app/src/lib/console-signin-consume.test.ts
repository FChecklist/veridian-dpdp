// Sign-in link consumer tests (P07). Fake fetch only.
import { describe, expect, test } from "bun:test"
import { consumeFromFragment, tokenFromFragment } from "./console-signin-consume"

const TOKEN = "abcDEF123_-abcDEF123_-abcDEF123_-abcDEF123A" // 43 characters, the same shape as a server token

describe("reading the token", () => {
  test("a well-formed fragment gives the token", () => {
    expect(tokenFromFragment(`#token=${TOKEN}`)).toBe(TOKEN)
  })
  test("no fragment, a query string, or another fragment key gives null", () => {
    expect(tokenFromFragment("")).toBeNull()
    expect(tokenFromFragment(`?token=${TOKEN}`)).toBeNull()
    expect(tokenFromFragment(`#other=${TOKEN}`)).toBeNull()
  })
  test("a malformed or too-short token is refused", () => {
    expect(tokenFromFragment("#token=short")).toBeNull()
    expect(tokenFromFragment("#token=%E0%A4%A")).toBeNull()
    expect(tokenFromFragment(`#token=${TOKEN}<script>`)).toBeNull()
  })
})

describe("consuming", () => {
  test("the fragment is cleared, then the token is posted in the body and never in the URL", async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const order: string[] = []
    const f = (async (url: string, init: RequestInit) => {
      order.push("post")
      calls.push({ url, init })
      return new Response(JSON.stringify({ message: "This link is valid." }), { status: 200 })
    }) as unknown as typeof fetch
    const out = await consumeFromFragment(f, `#token=${TOKEN}`, () => order.push("clear"))
    expect(order).toEqual(["clear", "post"])
    expect(calls[0].url).toBe("/api/console/signin/use")
    expect(calls[0].url).not.toContain(TOKEN)
    expect(String(calls[0].init.body)).toBe(JSON.stringify({ token: TOKEN }))
    expect(out).toEqual({ message: "This link is valid.", accepted: true })
  })
  test("no token: nothing is posted and the result is null", async () => {
    let posted = false
    const f = (async () => {
      posted = true
      return new Response("", { status: 200 })
    }) as unknown as typeof fetch
    expect(await consumeFromFragment(f, "", () => undefined)).toBeNull()
    expect(posted).toBe(false)
  })
  test("a malformed fragment is cleared and not posted", async () => {
    let cleared = false
    let posted = false
    const f = (async () => {
      posted = true
      return new Response("", { status: 200 })
    }) as unknown as typeof fetch
    expect(await consumeFromFragment(f, "#token=bad", () => (cleared = true))).toBeNull()
    expect(cleared).toBe(true)
    expect(posted).toBe(false)
  })
  test("a refused link shows the server's neutral message and is not accepted", async () => {
    const f = (async () => new Response(JSON.stringify({ message: "This link cannot be used. Ask for a new one." }), { status: 400 })) as unknown as typeof fetch
    const out = await consumeFromFragment(f, `#token=${TOKEN}`, () => undefined)
    expect(out).toEqual({ message: "This link cannot be used. Ask for a new one.", accepted: false })
  })
})
