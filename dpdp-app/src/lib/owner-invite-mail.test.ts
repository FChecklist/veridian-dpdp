// DPDP-027: the invite send path with a stub sender. No network, nothing sent.
import { describe, expect, test } from "bun:test"
import { type OwnerInviteDue, type OwnerInviteMessage, hasLink, renderOwnerInvite, runOwnerInvites, runOwnerInviteSends } from "../../../supabase/functions/_shared/owner-invite"

const due: OwnerInviteDue[] = [
  { membershipId: "m1", orgName: "Client One", firmName: "Firm", toEmail: "allowed@fixture.test", allowlisted: true },
  { membershipId: "m2", orgName: "Client Two", firmName: "Firm", toEmail: "other@fixture.test", allowlisted: false },
]

describe("owner invite e-mail (dry run)", () => {
  test("only the allowlisted address reaches the sender, and a second run adds nothing", async () => {
    const sent = new Map<string, OwnerInviteMessage>()
    const stub = async (m: OwnerInviteMessage) => {
      if (sent.has(m.membershipId)) return "duplicate" as const
      sent.set(m.membershipId, m)
      return "recorded" as const
    }
    expect(await runOwnerInvites(due, stub, "https://app.example.test/app/")).toEqual({ due: 2, recorded: 1, duplicate: 0, blocked: 1 })
    expect(await runOwnerInvites(due, stub, "https://app.example.test/app/")).toEqual({ due: 2, recorded: 0, duplicate: 1, blocked: 1 })
    expect([...sent.values()].map((m) => m.to)).toEqual(["allowed@fixture.test"])
    expect(sent.get("m1")?.subject).toBe("You were added by Firm")
  })
})

describe("owner invite e-mail (real send, stubbed)", () => {
  test("sends once, a second run does not send again, a provider failure is marked", async () => {
    const taken = new Set<string>()
    const sent: string[] = []
    const marks: string[] = []
    const deps = {
      claim: async (id: string) => {
        if (taken.has(id)) return { claimed: false }
        taken.add(id)
        return { claimed: true, email: `${id}@fixture.test`, idempotencyKey: `k-${id}` }
      },
      send: async (m: OwnerInviteMessage) => { if (m.membershipId === "m2") throw new Error("down"); sent.push(m.to); return "sent" as const },
      mark: async (id: string, status: string) => { marks.push(`${id}:${status}`) },
    }
    expect(await runOwnerInviteSends(due, deps, "https://app.example.test/app/")).toEqual({ due: 2, sent: 1, skipped: 0, failed: 1, held: 0, refused: 0 })
    expect(await runOwnerInviteSends(due, deps, "https://app.example.test/app/")).toEqual({ due: 2, sent: 0, skipped: 2, failed: 0, held: 0, refused: 0 })
    expect(sent).toEqual(["m1@fixture.test"])
    expect(marks).toEqual(["m1:sent", "m2:failed"])
  })

  test("a message the mail gate kept back is not recorded as sent; a name with a link is refused", async () => {
    const marks: string[] = []
    const deps = {
      claim: async (id: string) => ({ claimed: true, email: `${id}@fixture.test`, idempotencyKey: id }),
      send: async () => "held" as const,
      mark: async (id: string, status: string) => { marks.push(`${id}:${status}`) },
    }
    const linked = [due[0], { ...due[1], firmName: "Pay at evil.com now" }]
    expect(await runOwnerInviteSends(linked, deps, "https://app.example.test/app/")).toEqual({ due: 2, sent: 0, skipped: 0, failed: 0, held: 1, refused: 1 })
    expect(marks).toEqual(["m1:held", "m2:failed"])
    for (const bad of ["Pay at evil.shop now", "evil.com", "www.evil", "Example.in/pay Traders", "a@b"]) expect(hasLink(bad)).toBe(true)
    for (const good of ["Mehta & Co. (Delhi)", "Example.in Traders", "S.K. Jain", "M.K.Sharma"]) expect(hasLink(good)).toBe(false)
    const text = renderOwnerInvite({ ...due[0], orgName: "Example.in Traders" }, "https://app.example.test/app/").text
    expect(text).toContain("Example\u2024in Traders")
    expect(text).toContain("https://app.example.test/app/")
  })
})
