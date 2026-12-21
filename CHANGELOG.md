# Changelog

Veridian DPDP. Newest first. Dates are in IST (Indian Standard Time).

Every deployed change needs a new version here, in `dpdp-app/public/version.json` and in the Version section of `KNOWLEDGE-MAP.md`, all in the same pull request.

## 0.3.0 - 20 Dec 2026 (MINOR) - invite codes and client owners need approval

`not released`: not merged, not deployed, not applied to any database. Security fix from review DPDP-REV-1 (items G1 and G3; the review file is not in this repository). Deploy only after migration 0764 is applied by the owner (`docs/invite-approval-deploy-order.md`, step 4 comes before step 6).

- An invite code now makes a pending join request. The person gets no access until an owner approves it.
- New invite codes expire 7 days after they are issued. Codes that exist when 0764 is applied expire 7 days after that; a code already e-mailed stops working then.
- Only an owner can see, issue or re-issue the invite code, and an owner can revoke it (`dpdp-monday-email/render.ts` renders the invite line only for active owners, and staff e-mails have no invite line; `dpdp-monday-email/index.ts:353-365` sends only the live code, so a revoked or expired code is not sent). The Monday timer does not re-issue a code an owner revoked.
- A revoked owner cannot re-join with a code. An owner can invite them again with `dpdp_invite_owner`.
- An owner e-mail typed when a firm creates a client organisation is a pending owner. The invitation expires after 14 days. The invitee accepts it after signing in; the owner who sent it can withdraw it.
- An owner can invite a pending owner into an existing organisation (`dpdp_invite_owner`, 14 days). It sends no e-mail, and no app screen calls it yet.
- At most 50 requests or live owner invitations can wait in one organisation. Owner invitations older than 14 days do not count.
- Invoice and receipt e-mails are addressed to the oldest ACTIVE owner of the organisation, one row per payment. A pending owner is never chosen. If an organisation has no active owner, no receipt or invoice e-mail is sent (`dpdp-pay/index.ts:325`, `dpdp-invoice-email/index.ts:140`). The receipt is skipped and nothing is recorded or queued, so it is lost unless someone sends it by hand (no code retries it). Those two functions are not changed. REGRESSION from 0.2.10 when an organisation's only owner row is pending (owner decision, see `docs/invite-approval-deploy-order.md`, "Receipts and invoices").
- The AI-link people list (`dpdp_ai_link_register`, 0764 section 12) and the platform owner listing (`dpdp_owner_pending_claims`, 0764 section 13) show ACTIVE members only. The join also refuses a revoked code on `revoked_at` (0764 section 3).
- Trust assumption: owner invitations are accepted by the e-mail in the signed-in token. Owners must confirm the Supabase sign-up settings before 0764 is applied (deploy doc, "Trust assumption").
- Version records: dpdp-app/public/version.json, dpdp-app/CHANGELOG.md, KNOWLEDGE-MAP.md (all 0.3.0).

## 0.2.10 - 17 Dec 2026 (PATCH)

- Version bump for the current head of main (59c3fa9). Details: dpdp-app/CHANGELOG.md, 0.2.10 entry. Wording and guard changes only; payments stay off.

## 0.1.0 - 3 Nov 2026 (baseline)

- Starting point of this repository's version history. Nothing new was built for this version; it describes the code as it stands.
- 3 Nov 2026, 11:01 IST: the repository was created as a code-only copy (no history) of compliance-tracker commit `7ff2f835d78e`. It holds the website app (`dpdp-app/`), the ten `dpdp-*` Edge Functions, the inbound-mail worker, scripts, workflows and reference docs.
- 14 Nov 2026, 18:08 IST: a knowledge map was added (documentation only, no change to behaviour).
- The deploy, smoke and site-health workflows are manual only. The live site still deploys from compliance-tracker until the owner approves the switch-over.
- The earlier history of this code is in compliance-tracker, not here.
- Version tracking files (this changelog and `dpdp-app/public/version.json`) were added to this baseline. Documentation and metadata only; no code or payment change.
- Note: `dpdp-app/package.json` still says `0.0.1` (the untouched starter value) and was left alone. This changelog and `version.json` are the product version; the inbound-mail worker's own `package.json` says `0.1.0`.
