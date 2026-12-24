// DPDP-027: the invite send path with a stub sender. No network, nothing sent.
import { describe, expect, test } from "bun:test"
import { type OwnerInviteDue, type OwnerInviteMessage, runOwnerInvites } from "../../../supabase/functions/_shared/owner-invite"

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
