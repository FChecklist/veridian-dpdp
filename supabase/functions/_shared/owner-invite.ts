// Project DPDP, plan steps DPDP-026 and DPDP-027 (2026-12-24): the "you were added by <firm>" e-mail.
// DRY RUN ONLY: there is no provider call here. The sender passed in only records what would go out.
// PURE (no imports) so bun tests can run it with a stub sender.

export type OwnerInviteDue = { membershipId: string; orgName: string; firmName: string; toEmail: string; allowlisted: boolean }
export type OwnerInviteMessage = { membershipId: string; to: string; subject: string; text: string }
export type OwnerInviteSender = (m: OwnerInviteMessage) => Promise<"recorded" | "duplicate" | "blocked">

// Wording awaits the owner's approval (DPDP-069).
export function renderOwnerInvite(d: OwnerInviteDue, appUrl: string): { subject: string; text: string } {
  return {
    subject: `You were added by ${d.firmName}`,
    text: `${d.firmName} added you as the owner of ${d.orgName} on VERIDIAN AI DPDP.\n\nSign in with this e-mail address to accept: ${appUrl}\n\nThe invitation ends 14 days after you were added.`,
  }
}

/** Only allowlisted addresses reach the sender. The database checks the allowlist again when it records. */
export async function runOwnerInvites(due: OwnerInviteDue[], send: OwnerInviteSender, appUrl: string) {
  const summary = { due: due.length, recorded: 0, duplicate: 0, blocked: 0 }
  for (const d of due) {
    if (d.allowlisted !== true) { summary.blocked++; continue }
    summary[await send({ membershipId: d.membershipId, to: d.toEmail, ...renderOwnerInvite(d, appUrl) })]++
  }
  return summary
}

// The firm types both names, so neither may carry a link or an address into an e-mail we send.
export function hasLink(name: string): boolean {
  return /:\/\/|@|\bwww\.|\b[a-z0-9-]+\.(com|in|net|org|io|co|info|biz|xyz|me|link|app|ru|top)\b/i.test(name)
}

// DP-03 (30 Dec 2026): the real send. OFF until DPDP_OWNER_INVITE_SEND=on is set after the owner approves the wording above.
export type OwnerInviteClaim = { claimed: boolean; email?: string; idempotencyKey?: string }
export type OwnerInviteSendDeps = {
  claim: (membershipId: string) => Promise<OwnerInviteClaim>
  /** "held" = the mail gate kept the message back (TEST mode or a test account): nothing left, try again later. */
  send: (m: OwnerInviteMessage, idempotencyKey: string) => Promise<"sent" | "held">
  mark: (membershipId: string, status: "sent" | "failed" | "held") => Promise<void>
}

/** Each invitation is claimed in the database before it is sent, so two runs cannot send it twice. */
export async function runOwnerInviteSends(due: OwnerInviteDue[], deps: OwnerInviteSendDeps, appUrl: string) {
  const summary = { due: due.length, sent: 0, skipped: 0, failed: 0, held: 0, refused: 0 }
  for (const d of due) {
    if (hasLink(d.firmName) || hasLink(d.orgName)) {
      summary.refused++
      await deps.mark(d.membershipId, "failed")
      continue
    }
    const c = await deps.claim(d.membershipId)
    if (!c.claimed || !c.email || !c.idempotencyKey) { summary.skipped++; continue }
    let outcome: "sent" | "held"
    try {
      outcome = await deps.send({ membershipId: d.membershipId, to: c.email, ...renderOwnerInvite(d, appUrl) }, c.idempotencyKey)
    } catch {
      summary.failed++
      await deps.mark(d.membershipId, "failed")
      continue
    }
    // After the provider accepted it, it is never marked failed.
    await deps.mark(d.membershipId, outcome)
    summary[outcome]++
  }
  return summary
}
