// Console audit events (P07). Tests first.
import { describe, expect, test } from "bun:test"
import { AUDIT_KINDS, auditLine } from "./console-audit"

const hash = (s: string) => `h:${s.length}`
const T = 1_700_000_000_000

describe("audit line", () => {
  test("a kind on the closed list gives a line with the hashed actor and the time", () => {
    expect(auditLine({ kind: "signin_ok", actorRaw: "owner@example.com", atMs: T, hash })).toEqual({ kind: "signin_ok", actor: "h:17", atMs: T })
  })
  test("a kind not on the list is refused, including prototype names", () => {
    for (const k of ["delete_everything", "constructor", "__proto__", ""]) {
      expect(() => auditLine({ kind: k, actorRaw: "a", atMs: T, hash })).toThrow()
    }
  })
  test("the raw address never appears in the line (the line holds only kind, hashed actor and time)", () => {
    const line = JSON.stringify(auditLine({ kind: "signin_link_sent", actorRaw: "owner@example.com", atMs: T, hash }))
    expect(line).not.toContain("owner@example.com")
  })
  test("a hash that returns the raw address (no hashing) is refused", () => {
    expect(() => auditLine({ kind: "signin_ok", actorRaw: "owner@example.com", atMs: T, hash: (s) => s })).toThrow()
  })
  test("an empty actor or a bad time is refused", () => {
    expect(() => auditLine({ kind: "signin_ok", actorRaw: "", atMs: T, hash })).toThrow()
    expect(() => auditLine({ kind: "signin_ok", actorRaw: "a", atMs: 0, hash })).toThrow()
  })
  test("the closed list has the six sign-in kinds", () => {
    expect([...AUDIT_KINDS].sort()).toEqual(["signin_link_failed", "signin_link_refused", "signin_link_sent", "signin_ok", "signin_refused", "signin_unknown_link"])
  })
})
