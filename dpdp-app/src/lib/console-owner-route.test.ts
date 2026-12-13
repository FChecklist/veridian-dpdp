// Role-protected route skeleton (P07). Tests first. The role lookup is injected: no database here.
import { describe, expect, test } from "bun:test"
import { CONSOLE_OWNER_ROUTE_ENABLED, handleOwnerRoute } from "./console-owner-route"

const owner = async () => "owner"
const member = async () => "member"
const nobody = async () => null
const broken = async () => { throw new Error("db down") }
const session = { address: "owner@example.com" }

describe("flag", () => {
  test("the shipped flag is OFF and the route answers 404 with nothing read", async () => {
    expect(CONSOLE_OWNER_ROUTE_ENABLED).toBe(false)
    let looked = false
    const r = await handleOwnerRoute({ session, roleOf: async () => { looked = true; return "owner" } })
    expect(r.status).toBe(404)
    expect(looked).toBe(false)
  })
})

describe("when enabled", () => {
  test("no session is refused with 401", async () => {
    expect((await handleOwnerRoute({ enabled: true, session: null, roleOf: owner })).status).toBe(401)
  })
  test("a signed-in person who is not an owner gets 403 (server-side check)", async () => {
    expect((await handleOwnerRoute({ enabled: true, session, roleOf: member })).status).toBe(403)
  })
  test("no role on record gets 403 (deny by default)", async () => {
    expect((await handleOwnerRoute({ enabled: true, session, roleOf: nobody })).status).toBe(403)
  })
  test("a failed role lookup gets 403, never 200", async () => {
    expect((await handleOwnerRoute({ enabled: true, session, roleOf: broken })).status).toBe(403)
  })
  test("the owner role gets 200", async () => {
    expect((await handleOwnerRoute({ enabled: true, session, roleOf: owner })).status).toBe(200)
  })
  test("a role with different capitals is not the owner role", async () => {
    expect((await handleOwnerRoute({ enabled: true, session, roleOf: async () => "Owner" })).status).toBe(403)
  })
})
