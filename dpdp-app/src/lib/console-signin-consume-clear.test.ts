// Fragment clearing tests (P07, SW-6): the token leaves the address bar with history.replaceState, never by assigning location.hash.
import { describe, expect, test } from "bun:test"
import { clearFragmentWithHistory } from "./console-signin-consume"

describe("clearing the fragment (SW-6)", () => {
  test("history.replaceState is called once with the path and query and no fragment", () => {
    const calls: Array<[unknown, string, string]> = []
    const hist = { replaceState: (data: unknown, title: string, url: string) => calls.push([data, title, url]) }
    const loc = { pathname: "/console/signin", search: "?x=1" }
    clearFragmentWithHistory(loc, hist)()
    expect(calls).toEqual([[null, "", "/console/signin?x=1"]])
    expect(calls[0][2]).not.toContain("#")
  })
  test("location.hash is never assigned", () => {
    const loc = {
      pathname: "/console/signin",
      search: "",
      set hash(_v: string) {
        throw new Error("location.hash must not be assigned")
      },
    }
    const hist = { replaceState: () => undefined }
    expect(() => clearFragmentWithHistory(loc, hist)()).not.toThrow()
  })
})
