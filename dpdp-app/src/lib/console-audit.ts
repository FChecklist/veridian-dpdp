// Console audit EVENTS as a pure module (P07 builder work, console plan steps 43-46). Project: P07 (DPDP).
// Version: unreleased (set at release by the coordinator). Change ID: CHG-P07-20261213-AUDIT. Date: 2026-12-13.
// Plain English: an audit line may only use a kind from a CLOSED list, and it never holds a raw e-mail address or a token.
// The actor is passed through a one-way hash supplied by the caller (SHA-256 in production). Nothing here writes to a
// database; the caller stores the returned line.
export const AUDIT_KINDS = [
  "signin_link_sent",
  "signin_link_failed",
  "signin_link_refused",
  "signin_unknown_link",
  "signin_refused",
  "signin_ok",
] as const
export type AuditKind = (typeof AUDIT_KINDS)[number]
export type AuditLine = { kind: AuditKind; actor: string; atMs: number }

export function auditLine(input: { kind: unknown; actorRaw: string; atMs: number; hash: (s: string) => string }): AuditLine {
  if (typeof input.kind !== "string" || !(AUDIT_KINDS as readonly string[]).includes(input.kind)) throw new Error("audit kind is not on the closed list")
  if (typeof input.actorRaw !== "string" || input.actorRaw.length === 0) throw new Error("actor is required")
  if (!Number.isInteger(input.atMs) || input.atMs <= 0) throw new Error("time must be a positive whole number")
  const actor = input.hash(input.actorRaw)
  // The hash must be a real digest, not the raw value: a hash that returns the address would leak it.
  if (typeof actor !== "string" || actor.length === 0 || actor === input.actorRaw || actor.includes(input.actorRaw)) {
    throw new Error("the actor must be one-way hashed before it reaches an audit line")
  }
  return { kind: input.kind as AuditKind, actor, atMs: input.atMs }
}
