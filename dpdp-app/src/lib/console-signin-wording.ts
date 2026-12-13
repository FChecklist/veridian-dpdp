// Sign-in MAIL WORDING, bound to the code (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINWORDING. Date: 2026-12-13.
// Plain English: the subject and the body of the sign-in link mail live HERE, in one place, and are used by the sender.
// The sender never takes wording from a caller. Approval is a CODE change: `approved` below is false until the owner approves
// the text, and then the owner-approved text is committed with that flag. The placeholders are shown visibly so an unapproved
// mail can never look finished. Nothing here is legal text.
export type SigninMailWording = { approved: boolean; subject: string; body: string }

export const SIGNIN_MAIL_WORDING: SigninMailWording = {
  approved: false,
  subject: "[[sign-in mail subject: owner to approve]]",
  body: "[[sign-in mail body: owner to approve]]",
}
