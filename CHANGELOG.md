# Changelog

Veridian DPDP. Newest first. Dates are in IST (Indian Standard Time).

Every deployed change needs a new version here, in `dpdp-app/public/version.json` and in the Version section of `KNOWLEDGE-MAP.md`, all in the same pull request.

## 0.11.1 - not released yet (PATCH) (2 Jan 2027)

- Owner wording on the public pages: DPDP only, no links to other products or the Sales Partner page, "Add DPDP to your existing practice". Detail in `dpdp-app/CHANGELOG.md`. Not deployed.

## Unreleased - CHG-DPDP-20261230-002 (no version bump, not deployed, not run on any live database)

- Migration 0809: a firm account is never a client account by the setter rule in `dpdp.is_client_org`. A client link still makes a client. Needs 0802 first. Applying needs the owner's yes.


## 0.6.2 - not released yet (PATCH) (28 Dec 2026)

- Step logo: the figures-and-steps mark at the top left of the public pages and the sign-in pop-up, "Step by Step. Discover. Decide. Do." on computers, and new tab icons. Not deployed.

- Fixed: reloading a public page with no network now shows the existing offline page. It showed the browser's `ERR_FAILED` because the kept copy of `/offline.html` had come through a redirect. Not deployed yet.
- CHG-DPDP-20261228-CONSOLELINK: the platform owner's payments panel inside the app has a link to the temporary ₹1 / US$ 1 payment test. Not deployed.
- Also covers DPD-16 (PR #106), already deployed: private pages now get only `Referrer-Policy: no-referrer`.

## 0.6.1 - not released yet (PATCH) - CHG-DPDP-20261227-001 (27 Dec 2026)

- What: a temporary owner-only payment test page `/paytest/` (₹1 and US$ 1, six PASS/FAIL steps) and a temporary footer link "Payment test".
- Why: owner order, 27 Dec 2026, to test payment end to end without changing any existing payment flow. It is the one exception to the 0.2.2 rule of no public payment-test link.
- Where: new Edge Function `supabase/functions/dpdp-paytest`, `dpdp-app/paytest/`, `dpdp-app/src/components/PaymentTest.tsx`, footers. `dpdp-pay`, prices and firm billing are unchanged. No migration.
- How: signed-in platform owner -> `dpdp-paytest` -> Moneypenny `game_pay` -> the payment service and the existing pay window.
- Secrets (names only): `MNP_URL`, `MNP_KEY_ID`, `MNP_KEY_SECRET`, `PAYTEST_ENABLED` (off unless "1").
- Tests: unit tests with a stand-in Moneypenny. No real payment made.
- Remove after the test: the page, the function, the footer line and `TEMP_PAYTEST_LINK`.

## Unreleased - Claude connector (deployed 26 Dec 2026, switched off)

- Status: `dpdp-ai-link` and the app were deployed on 26 Dec 2026 (no version bump). The connector stays off until the owner sets `MCP_TOKEN_KEY` and redeploys.

- New: an MCP server at `/mcp` with OAuth 2.1 sign-in (`/oauth/*`, two `/.well-known` documents) and the page `/app/connect/` with an "Add to Claude" button. Tools read the compliance list and make the same small edits and drafts the AI link allows. No payment tools and no prices.
- Off until the Pages secret `MCP_TOKEN_KEY` (32+ characters) is set. `MCP_WRITES_OFF=1` makes it read-only.
- The Allow page shows who is signed in. Suggestions need the edit permission. The plan register is not offered. A retried token refresh keeps the connection.
- Needs the `dpdp-ai-link` function with the key header deployed first. No database migration.

## Unreleased - AI link key header (deployed 26 Dec 2026)

- `dpdp-ai-link`: a server-to-server caller may send the AI link key in the `x-dpdp-link-key` request header, with `_` in its place in the address. Existing links work as before.

## 0.6.0 - released 25 Dec 2026 (MINOR) - CHG-DPDP-20261225-011

- Released 25 Dec 2026: migrations 0798 to 0805 applied to the live database; functions dpdp-monday-email, dpdp-inbound-mail, dpdp-lifecycle-email, dpdp-pay and the app deployed. The entries below that say not applied or not deployed describe the state when they were written.
- Public pages: the "online payment is not switched on" wording is removed (owner order, 25 Dec 2026).

## Unreleased - CHG-DPDP-20261225-010 (no version bump, not deployed, not run on any live database)

- Migration 0805: one price settings table with history that only the database owner can write. A firm pays by the year: a base price with a number of clients included and a price for each further client; a client added during a paid year is charged for the rest of it at the next renewal; paid periods are not changed by a price change. No monthly payment for a firm.
- Pages, e-mail text and screen fallbacks take prices from `dpdp-app/data/prices.json` (`node scripts/generate-prices.mjs`); a test fails on a typed-in price.
- "CA / CS / auditor / lawyer firm" on public pages.

## Unreleased - CHG-DPDP-20261225-009

- Migration 0804: only CA / CS / auditor / lawyer firms open accounts; organisations that already have an account keep it.

## Unreleased - CHG-DPDP-20261225-008 and -007

- Migration 0803: a client can change firms; the client's owner asks, the new firm accepts, nothing is deleted.
- Migration 0802: a client is never shown a price or payment state and is not paused when its firm has not paid.

## Unreleased - CHG-DPDP-20261225-006 (no version bump, not deployed, not run on any live database)

- Migration 0801: while an ending waits, the client stays under the firm and billing does not change; the link to the firm ends only when the organisation has been removed; cancelling an ending gives the firm its access back. A firm's client is never asked to pay.
- Apply 0801 after 0800. Roll back in the order 0801, 0800, 0799, 0798; the earlier files now refuse to run or roll back while a later step is in place.

## Unreleased - CHG-DPDP-20261225-005 (no version bump, not deployed, not run on any live database)

- Migration 0800: a billing e-mail opt-out is kept when an organisation ends; organisations that are ending or have ended are left out of the payment-due e-mail list; a client that ended its engagement no longer counts towards the firm (the link is kept as history).
- Reply contacts of open requests stay on screen when the consent requests are not available.
- Apply 0800 after 0798 (and 0799). Roll 0800 back before 0798.

## Unreleased - CHG-DPDP-20261225-004 (no version bump, not deployed, not run on any live database)

- Added (points 19, 25, 27, 28 of docs/dpdp-points-19-37.md), migration 0799: a request form on the published client page with a reference number and limits; consent requests that the owner approves before one link per person is made; a recorded "I have read it" for the privacy notice and a line about it in the Monday e-mail.
- Nothing sends an e-mail by itself for consent links; the organisation passes them on, and can make a new link for anyone who has not answered.
- The request form appears only when the website has PUBLIC_REQUEST_KEY, TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY, and the platform owner has set the same key with `dpdp_set_public_request_key`.
- Order: 1. deploy the dpdp-monday-email and dpdp-inbound-mail functions, 2. apply 0798 then 0799, 3. deploy the app, 4. set the three website variables and the key.
- Rolling back: 0799 first, then 0798. The 0799 rollback keeps the removal of a reply contact when its request is closed.

## Unreleased - CHG-DPDP-20261225-003 (no version bump, not deployed, not run on any live database)

- Added (points 21, 23, 24, 27, 30 to 37 of docs/dpdp-points-19-37.md), migration 0798: first-reply record and grievances on the daily clock list; detailed report on the breach clock; notice to affected people with four parts and a print view; retention start date and a daily step that creates one deletion task; told-on date before a deletion is marked done; inside or outside India on register lines and in the evidence pack; renewal date on proof records; a firm view of open and late items per client; a stored internal review; an owner-run client exit.
- Order: 1. deploy the dpdp-monday-email function (it works with or without the new database step), 2. apply migration 0798, 3. deploy the app.
- Also deploy dpdp-inbound-mail with step 1: it recognises the new notice wording in replies.
- The retention sweep keeps History, audit, money, terms, consent and notice records and the organisation row, and leaves an organisation on legal hold untouched.
- Rolling back: 0799 first, then 0798. The 0798 rollback cancels endings that owners started.
- The first daily clock list is unchanged; the function reads the new second list. Records that existed before are not marked as missing a first reply.

## Unreleased - CHG-DPDP-20261225-002 (no version bump, not run on any live database)

- Added (DPDP-096): a committing back-fill of the starter list for existing organisations and its rollback by run id (`db/backfill/`). The rollback keeps any row somebody has used. Running it needs the owner's approval.

## 0.5.0 - released 25 Dec 2026 (MINOR) - 0.4.0 (BRD batch 1) combined with main's 0.3.0 (OD-10)

Released 25 Dec 2026 (IST): migrations 0764 to 0797 applied to the live database; functions dpdp-monday-email, dpdp-inbound-mail, dpdp-lifecycle-email and dpdp-ai-link and the app deployed. Notes below that say not applied or not deployed describe the state when they were written.

- Changed (CHG-DPDP-20261224-006, no version bump, not deployed): `supabase/functions` now matches compliance-tracker main's live code (central payment service, marketing pass-through, weekly ICP block, sign-in mail hook) plus this version's behaviour. `dpdp-pay` is the live copy unchanged.
- Changed (CHG-DPDP-20261224-001): the app says and computes a 14-day reply, as the Privacy Notice does, and keeps 90 days for resolution: My data, the request list, the inbound-mail reply date and proposed migration 0787 (not applied anywhere).
- Added (DPDP-025 to 031, 046 to 050): client-owner invite states (dry run only, nothing is e-mailed), contact types, recipient groups and the starter list at organisation creation. Migrations 0772 to 0775 are not applied anywhere.
- Added (DPDP-051 to 059): per-person answers, a one-use answer link and dashboard counts. The Discover e-mail block is off unless `DPDP_DISCOVER_GROUPS` is set. Migrations 0779 to 0781.
- Added (DPDP-060 to 068, 070 to 072): decision records (nothing is deleted), own-history views, a data map and history e-mails in dry run. Migrations from 0782.
- Changed: website copy for CA, CS and auditors. History is append-only and new history rows carry no e-mail address (0770, 0771).
- Added (DPDP-046 to 048): the starter list now has all 12 names from the library (firm and institution lists together), not only the 7 of the organisation's own product. Migration 0793, not applied anywhere.
- Not done: DPDP-057 (no test environment). New wording is not owner-approved.
- Added, DRAFT and not owner-approved (DPDP-032 to 044): versioned client policy text, Grievance Officer save, publish and unpublish, and a public page `/o/<slug>` that is off unless `CLIENT_PAGES_ENABLED=on`. A database switch, off when applied and settable only by the platform owner, also blocks publishing and the public read; publishing pins the version shown. Migrations 0776 to 0778 are not applied anywhere.
- what: merge of main (PR 60, OD-10) into the BRD batch 1 branch. Both sets of behaviour are kept; no new feature, migration or wording.
- why: both lines bumped from the same base, so one version above both is needed.
- where: every version pin (package.json, public/version.json, health route, public-surface.mjs, site-health.mjs, page footers, version tests, KNOWLEDGE-MAP.md).
- tests: CI on the pull request. Not deployed, not released, nothing run against a database.

## 0.4.0 - not released yet (MINOR) - BRD batch 1

- Not deployed, not released. Details, file references and what is not done: dpdp-app/CHANGELOG.md, 0.4.0 entry.
- Four BRD items in the database and app code: consent-link token stored as a hash, Grievance Officer designation, 30-day internal target for grievances, and a proposal to move the Monday digest to 09:00 IST (`db/pending-migrations/0767`, marked DO NOT APPLY).
- Version pins moved to 0.4.0 in package.json, public/version.json, the health route, the footer on every served page and KNOWLEDGE-MAP.md.

## 0.3.2 - 21 Dec 2026 (PATCH) - renumber the app_runtime migration to 0768; owner decision on the pending-owner receipt recorded

`not released`: not merged, not deployed, not applied to any database. Apply migrations 0764 and 0768 before this app goes live (`docs/invite-approval-deploy-order.md`).

- Changed: the app_runtime write-revoke migration is renumbered from 0765 to 0768 (`db/pending-migrations/0768_dpdp_membership_app_runtime_no_write.sql`, its down file, `db/tests/0768_rollback_checks.sql`, and the references in `db/tests/run-chain.sh`, the 0764 tests and the docs). Numbers 0765 to 0767 are reserved for PR 56 under the owner's approval. The SQL body of 0768 is unchanged.
- Decided, not built: finding MJ-5. Owner decision of 21 Dec 2026: when an organisation's only owner is still pending, the payment receipt goes to that pending owner now (option b). This version does not build it. The recipient is chosen in `dpdp_timer_invoice_details` (0764 section 10), which picks ACTIVE owners only. Changing that function is a schema change, and it was not made. Until it is, `supabase/functions/dpdp-pay/index.ts:325` still skips the receipt when the only owner is pending.
- Version records (all 0.3.2): `dpdp-app/public/version.json`, `dpdp-app/package.json`, `dpdp-app/functions/api/status/_health.ts`, `dpdp-app/src/lib/public-surface.mjs`, the page footers, `dpdp-app/src/lib/release-0-2-2.test.ts` and `KNOWLEDGE-MAP.md`.
- Tests: no new test in 0.3.2, because no code path changed for MJ-5. No CI job runs the `dpdp-pay` Edge Function code: no workflow in `.github/workflows` refers to `dpdp-pay`.

## 0.3.1 - 21 Dec 2026 (PATCH) - audit round 6 fixes to the 0.3.0 invite approval change

`not released`: not merged, not deployed, not applied to any database. Round 6 answers two independent audits (DPDP-A5 and DPDP-B5), both FAIL on head 080b17cd. Apply migrations 0764 and 0768 before this app goes live (`docs/invite-approval-deploy-order.md`).

- Fixed: the AI link's job rows (`dpdp__ai_link_job_rows`, 0764 section 14) no longer show a PENDING assignee's e-mail. Before, that e-mail showed when hide-emails was off. With hide-emails off, an ACTIVE assignee's e-mail still shows; that is the owner's setting (hide-emails is on by default, `0720_dpdp_ai_link_hide_emails_default.sql:13`).
- Fixed: app_runtime can no longer INSERT, UPDATE or DELETE `dpdp.membership` directly (migration 0768, `db/pending-migrations/0768_dpdp_membership_app_runtime_no_write.sql`; SELECT is kept). Every function that writes the table is SECURITY DEFINER, so the approval RPCs keep working. Test section 15 checks the refused writes and the approval as app_runtime.
- Corrected: the attribution of the active-owner digest filter in the 0.3.0 entry below (the digest is built for active members in `dpdp.build_monday_digests`, `0657_dpdp_wo016_step2_invite_and_link_personalization.sql:402`; `dpdp-monday-email/render.ts:739` adds the invite line only to owner digests). The test counts in `dpdp-app/CHANGELOG.md`. The 0764 section 7 header (the exact list of changes against 0609). The 0764 up file now runs in one transaction. The deploy doc's rollback, check query and hand-deploy steps.
- Not fixed, owner decisions or actions: (a) receipts when an organisation's only owner is pending (`supabase/functions/dpdp-pay/index.ts:325`; two options in the deploy doc, "Receipts and invoices"); (b) owner-invitation trust: the code does not check e-mail confirmation; the owner must confirm it in Supabase Auth before 0764 (deploy doc, "Trust assumption").
- Version records: `dpdp-app/public/version.json`, `dpdp-app/package.json`, `dpdp-app/functions/api/status/_health.ts`, `dpdp-app/src/lib/public-surface.mjs`, the page footers and `KNOWLEDGE-MAP.md` (all 0.3.1).

## 0.3.0 - 20 Dec 2026 (MINOR) - invite codes and client owners need approval

`not released`: not merged, not deployed, not applied to any database. Security fix from review DPDP-REV-1 (items G1 and G3; the review file is not in this repository). Deploy only after migration 0764 is applied by the owner (`docs/invite-approval-deploy-order.md`, step 4 comes before step 6).

- An invite code now makes a pending join request. The person gets no access until an owner approves it.
- New invite codes expire 7 days after they are issued. Codes that exist when 0764 is applied expire 7 days after that; a code already e-mailed stops working then.
- Only an owner can see, issue or re-issue the invite code, and an owner can revoke it. The Monday digest is built for ACTIVE members only (`dpdp.build_monday_digests`, `db/reference-migrations-from-compliance-tracker/0657_dpdp_wo016_step2_invite_and_link_personalization.sql:402`). The renderer adds the invite line only to owner digests (`supabase/functions/dpdp-monday-email/render.ts:739`), so staff e-mails have no invite line. `supabase/functions/dpdp-monday-email/index.ts:353-365` sends only the live code, so a revoked or expired code is not sent. The Monday timer does not re-issue a code an owner revoked.
- A revoked owner cannot re-join with a code. An owner can invite them again with `dpdp_invite_owner`.
- An owner e-mail typed when a firm creates a client organisation is a pending owner. The invitation expires after 14 days. The invitee accepts it after signing in; the owner who sent it can withdraw it.
- An owner can invite a pending owner into an existing organisation (`dpdp_invite_owner`, 14 days). It sends no e-mail, and no app screen calls it yet.
- At most 50 requests or live owner invitations can wait in one organisation. Owner invitations older than 14 days do not count.
- Invoice and receipt e-mails are addressed to the oldest ACTIVE owner of the organisation, one row per payment. A pending owner is never chosen. If an organisation has no active owner, no receipt or invoice e-mail is sent (`dpdp-pay/index.ts:325`, `dpdp-invoice-email/index.ts:140`). The receipt is skipped and nothing is recorded or queued, so it is lost unless someone sends it by hand (no code retries it). Those two functions are not changed. REGRESSION from 0.2.10 when an organisation's only owner row is pending (owner decision, see `docs/invite-approval-deploy-order.md`, "Receipts and invoices").
- The AI-link people list (`dpdp_ai_link_register`, 0764 section 12) and the platform owner listing (`dpdp_owner_pending_claims`, 0764 section 13) show ACTIVE members only. The join also refuses a revoked code on `revoked_at` (0764 section 3).
- Trust assumption: owner invitations are accepted by the e-mail in the signed-in token. Owners must confirm the Supabase sign-up settings before 0764 is applied (deploy doc, "Trust assumption").
- Version records: dpdp-app/public/version.json, dpdp-app/CHANGELOG.md, KNOWLEDGE-MAP.md (all 0.3.0).

## 0.3.0 - 23 Dec 2026 (on main, PR 60) (MINOR, not deployed)

- Owner UX decision OD-10, option A: "Where it is kept", "Who looks after it?" and "Where the original is kept" are a dropdown of the usual answer plus "Other (write it)"; the stored text keeps the same shape. Five other fields stay typed pending an owner decision. Details: dpdp-app/CHANGELOG.md, 0.3.0 entry. No migration; payments stay off.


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
