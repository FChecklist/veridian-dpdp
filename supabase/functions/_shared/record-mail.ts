// Project DPDP, plan steps DPDP-061 and DPDP-066 (2026-12-24): the decision e-mail and the weekly history e-mail.
// DRY RUN ONLY: there is no provider call here. The recorder passed in only records what would go out.
// PURE (no imports) so bun tests can run it with a stub recorder.

export type DecisionMailDue = { decisionId: string; membershipId: string; orgName: string; itemName: string; action: "delete" | "move_to_link"; link: string | null; toEmail: string; allowlisted: boolean }
export type HistoryMailDue = { membershipId: string; orgName: string; toEmail: string; allowlisted: boolean }
export type RecordResult = "recorded" | "duplicate" | "blocked"
export type MailText = { subject: string; text: string }

// Wording awaits the owner's approval (DPDP-069).
export function renderDecisionMail(d: DecisionMailDue, appUrl: string): MailText {
  const what = d.action === "delete" ? "delete" : `move to ${d.link ?? ""}`
  return {
    subject: `A decision about ${d.itemName}`,
    text: `${d.orgName} recorded a decision about ${d.itemName}: ${what}.\n\nThis is a record. VERIDIAN has not deleted or moved anything.\n\n${appUrl}`,
  }
}

// Wording awaits the owner's approval (DPDP-069).
export function renderHistoryMail(d: HistoryMailDue, appUrl: string): MailText {
  return { subject: "Your history", text: `See what you have done for ${d.orgName}:\n${appUrl}#my-history` }
}

/** Only allowlisted addresses reach the recorder. The database checks the allowlist again when it records. */
export async function runRecordMails<D extends { allowlisted: boolean }>(due: D[], record: (d: D, m: MailText) => Promise<RecordResult>, render: (d: D) => MailText) {
  const summary = { due: due.length, recorded: 0, duplicate: 0, blocked: 0 }
  for (const d of due) {
    if (d.allowlisted !== true) { summary.blocked++; continue }
    summary[await record(d, render(d))]++
  }
  return summary
}
