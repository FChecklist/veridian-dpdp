// Invite code answers, and the sign-in address removed on sign-out. Project DPDP, 31 Dec 2026.
import { describe, expect, test } from "bun:test"
import { RpcFailure } from "./api"
import { joinRefusal } from "./join-code"

describe("joinRefusal", () => {
  test("a refused code gives the server's sentence", () => {
    expect(joinRefusal(new RpcFailure({ code: "22023", message: "That invite link is not valid or has expired" }))).toBe("That invite link is not valid or has expired")
    expect(joinRefusal(new RpcFailure({ code: "53400", message: "waiting list full" }))).toBe("waiting list full")
  })
  test("no answer about the code gives nothing", () => {
    expect(joinRefusal(new RpcFailure({ code: "PGRST202", message: "missing" }))).toBeNull()
    expect(joinRefusal(new RpcFailure({ message: "Failed to fetch" }))).toBeNull()
    expect(joinRefusal(new Error("offline"))).toBeNull()
  })
})
