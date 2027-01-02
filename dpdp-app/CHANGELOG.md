# VERIDIAN DPDP site: changelog

Newest first. One entry per release: version, release date, then what / why / where / how / logic / input / output / tests.

## 0.11.1 - not released yet (PATCH): owner wording on the public pages (2 Jan 2027)

- What: footers lose the links to Startup Coach and IT Services by Rajat Agarwal and the ownership sentence; the footer ends "© 2026 VERIDIAN. All rights reserved.". The "Sales Partner" links are gone from the public headers and the home page. "Become a partner firm" now reads "Add DPDP to your existing practice". "Already a Partner or a client? Sign in" now reads "Already registered? Sign in". A few "join / become a partner" lines on the home page are reworded.
- Why: owner order, 2 Jan 2027: the site shows DPDP only, and CA / CS firms are not asked to join someone else.
- Where: `dpdp-app` public pages only. The bodies of Terms, Privacy, Refund, Contact and the other legal pages are unchanged (their footers changed). No database, Edge Function, price or payment change. The /partner/ pages and the signed-in app are unchanged.
- Tests: CI on the pull request.

## 0.11.0 - released 2 Jan 2027 (MINOR): the firm that set a client up can give jobs (PR 125, DP-20)

- What: the firm recorded as having set a client up can give that client's jobs to people, not only the client's owner. History names it "The accountant partner".
- Why: DP-20; owner decision of 2 Jan 2027.
- Where: `dpdp-app` and database change 0813 (one function, `dpdp_assign_person`), applied to the DPDP project on 2 Jan 2027 before the app. Reversal file in `db/pending-migrations/down/`. No Edge Function deploy, no e-mail setting or price change.
- Tests: CI on the audited head 6cff2d3 (includes the database job) and on merged main. The live function body was compared with the file. Signed-in screens not tried on the live site.

## 0.10.1 - released 2 Jan 2027 (PATCH): folded reading panels and five small screen fixes (PRs 137, 138)

- What: on the signed-in page, "Where things stand", Data map, own history, audit log, DPDP policy and History sit folded under one line, "Summary, records and history" (the choice is kept on the device; `#audit-log` and `#my-history` open it). A firm that pressed "Later" sees no tick beside "Your list"; the header Menu closes after a choice; opening "Add a client" keeps the bulk-add result list; a semicolon sheet with a comma in a client name splits correctly; a long or unknown mobile number is not cut or shown as another code.
- Why: DP-15 and the notes of the audit of PRs 123 to 129.
- Where: `dpdp-app` only. No database change, no Edge Function deploy, no e-mail or price change.
- Tests: CI on both audited heads and on merged main. Signed-in screens not tried on the live site.

## 0.10.0 - released 31 Dec 2026 (MINOR): fixes for open minor audit findings (PR 133)

- The waiting-for-approval screen also shows at later sign-ins (database 0816). A refused invite code shows the server's sentence; with no answer the code is kept.
- Consent answers can no longer be changed or removed by the app roles (database 0814). Log rows for unknown link tokens are capped (database 0815).
- Caps on the failed sign-in report; the AI link service believes forwarded address headers only with the shared proxy secret. Adds base-uri and object-src to the header policy.
- Edge Functions deployed: dpdp-audit and dpdp-ai-link. The first dpdp-ai-link build lacked an import and was rolled back; the fixed build (PR 135) was deployed later the same day. No secret or e-mail switch changed.

## 0.9.0 - released 31 Dec 2026 (MINOR): mobile number boxes and the bulk-add billing note

- Sign-up and "Complete your profile": "Phone" is now a country code list and a number box. The code is pre-selected from the visitor's country (Cloudflare's same-site trace page, not stored), else +91. It is saved as one line, so saved numbers keep working.
- The bulk-add panel on "My clients" says which clients are billed to the firm, according to the firm's plan. Clients are never billed. No price change.
- No database change. No Edge Function deploy. The invitation e-mail stays off.

## 0.8.0 - released 31 Dec 2026 (MINOR): DPDP part of P2 and firm start

- A firm can add many clients from a pasted sheet or CSV, up to 100 at a time; each row is checked first.
- A firm's sign-up, own-list and first-client screens show the same three numbered steps; finished set-up cards stay folded above the open one.
- "Copy weekly summary" on each client row (counts only; nothing is sent) and "Save as PDF" on the evidence pack.
- "Give a job to someone" lists people already named, and "Me" fills your own address.
- "Sales Partner" and "My data" sit under one "Menu" when signed in; optional sign-up boxes sit below the terms tick; "Share VERIDIAN" opens the phone's share sheet.
- The weekly e-mail can put a person's own jobs first, but this is switched off and its server function is not deployed: the e-mail is unchanged.
- No database change. The invitation e-mail stays off.

## 0.7.0 - released 31 Dec 2026 (MINOR): DPDP P1 and part of P2

- One price sentence on the firm, sign-up and sign-in screens; sign-in says clients and staff pay nothing.
- A firm can add or change a client's owner until one accepts, and name a colleague on "Add a client" (database changes 0811, 0812).
- Set-up ends with "Check your answers"; the classify form asks one question at a time.
- One column on a phone; a new firm can add a client first; the public "Payment test" link is removed.
- The invitation e-mail stays off.

## 0.6.3 - released 30 Dec 2026 (PATCH): DPDP P0 items DP-01 to DP-05 and DP-33


- "Become a partner firm" opens the firm page; Sales Partner is its own small link.
- After adding a client: copy or WhatsApp the sign-in message. Owner e-mail is required.
- Invitation e-mail can be sent once and sent again; OFF until approved (migration 0810, not applied).
- A firm's client sees "Who looks after what?" after confirming.
- Back key and refresh keep the set-up steps and what was typed.

## Unreleased - 29 Dec 2026 (legal wording; not deployed)

- Legal pages say they were drafted with AI and reviewed by the management of IT Services by Rajat Agarwal. Wording only; no price, setting, database or behaviour change.
- The public client page no longer shows a draft banner.

## 0.6.2 - released 28 Dec 2026 (PATCH)

- Fixed: reloading a public page with no network now shows the existing offline page. It showed the browser's `ERR_FAILED` because the kept copy of `/offline.html` had come through a redirect. Not deployed yet.
- Also covers DPD-16 (PR #106), already deployed: private pages now get only `Referrer-Policy: no-referrer`.

### DPD-16 detail

- Fixed: private pages (/app/, /p/, /act/, /unsubscribe/, /copy/, /console/ and the other private prefixes) were sent two Referrer-Policy values. Each now gets only `no-referrer`. No other header changes.
- Cause: `_headers` wrote each private path twice and Cloudflare Pages keeps only the last block for a path, so the detach line was lost. Each pair is now one block, and the header model and tests follow the same rule.

## 0.6.1 - not released yet (PATCH) - CHG-DPDP-20261227-001 (27 Dec 2026)

- What: a temporary owner-only payment test page `/paytest/` (₹1 and US$ 1, six PASS/FAIL steps) and a temporary footer link "Payment test".
- Why: owner order, 27 Dec 2026, to test payment end to end without changing any existing payment flow. It is the one exception to the 0.2.2 rule of no public payment-test link.
- Where: new Edge Function `supabase/functions/dpdp-paytest`, `dpdp-app/paytest/`, `dpdp-app/src/components/PaymentTest.tsx`, footers. `dpdp-pay`, prices and firm billing are unchanged. No migration.
- How: signed-in platform owner -> `dpdp-paytest` -> Moneypenny `game_pay` -> the payment service and the existing pay window.
- Secrets (names only): `MNP_URL`, `MNP_KEY_ID`, `MNP_KEY_SECRET`, `PAYTEST_ENABLED` (off unless "1").
- Tests: unit tests with a stand-in Moneypenny. No real payment made.
- Remove after the test: the page, the function, the footer line and `TEMP_PAYTEST_LINK`.

## 0.6.0 - released 25 Dec 2026 (MINOR) - CHG-DPDP-20261225-011

- Released 25 Dec 2026: migrations 0798 to 0805 applied to the live database; functions dpdp-monday-email, dpdp-inbound-mail, dpdp-lifecycle-email, dpdp-pay and the app deployed. The entries below that say not applied or not deployed describe the state when they were written.
- Public pages: the "online payment is not switched on" wording is removed (owner order, 25 Dec 2026).

## Unreleased - CHG-DPDP-20261227-001 (no version bump, not deployed)

- Terms clause 14 (arbitration seat and courts) and the Disclaimer now name New Delhi, India (owner answer of 27 Dec 2026). Files: dpdp-app/public/terms/index.html, dpdp-app/public/disclaimer/index.html, and the pinned test. The Terms consent version stays 2026-10-13.

## Unreleased - CHG-DPDP-20261225-003 (no version bump, not deployed)

- Changed: after the payment window, the app and `dpdp-pay/verify` use one sentence when a payment cannot be confirmed, and the payment screens do not ask to pay again beside it. The frame's messages from before a payment window opens keep their own words.
- Every payment panel and the first-visit prompt on a page follow the same hold. An unconfirmed one stays in the browser for 24 hours, or until the account shows the payment.
- Deploy order: the app first, then the `dpdp-pay` function. The function uses the new sentence only for an app that asks for it, so an app built earlier still gets the texts it can explain if the order is reversed.
- Docs: corrected two sentences in `docs/invite-approval-deploy-order.md`.

## Unreleased - CHG-DPDP-20261225-001 (no version bump, not deployed)

- The weekly e-mail waits and asks again when the mail provider answers "too many requests" (429), up to four tries. File: supabase/functions/_shared/resend-retry.ts.

## 0.5.0 - released 25 Dec 2026

Released 25 Dec 2026 (IST): migrations 0764 to 0797 applied to the live database; functions dpdp-monday-email, dpdp-inbound-mail, dpdp-lifecycle-email and dpdp-ai-link and the app deployed. Notes below that say not applied or not deployed describe the state when they were written.

- Changed (CHG-DPDP-20261224-005): plain wording from the 24 Dec 2026 audit on screens, e-mail text, help cards and the home page; database messages and History lines through proposed migration 0797 (not applied anywhere). Not deployed.
- not released yet (MINOR) - 0.4.0 (BRD batch 1) combined with main's 0.3.0 (OD-10)

- Grievance Officer appointment type is chosen by the user, never pre-set (change CHG-DPDP-20261224-002, owner decision; no version bump; migration 0795 not applied, not deployed). The officer form, profile card and opening page start empty; `dpdp_save_officer` refuses a new officer without it. Apply 0795 before deploying this app build.

- Changed (CHG-DPDP-20261224-001): the app says and computes a 14-day reply, as the Privacy Notice does, and keeps 90 days for resolution: My data, the request list, the inbound-mail reply date and proposed migration 0787 (not applied anywhere).
- Home page (project DPDP, no version bump, not deployed): owner-chosen hero title "Add DPDP to your practice" (one constant, `HERO_TITLE` in `src/lib/home-copy.mjs`), tagline "Discover, Decide, Do" above it, audience CA, CS and auditors. Pinned tests updated to match.
- what: merge of main (PR 60, OD-10) into the BRD batch 1 branch. Both sets of behaviour are kept; no new feature, migration or wording.
- why: both lines bumped from the same base, so one version above both is needed.
- where: every version pin (package.json, public/version.json, health route, public-surface.mjs, site-health.mjs, page footers, version tests, KNOWLEDGE-MAP.md).
- tests: CI on the pull request. Not deployed, not released, nothing run against a database.

## 0.4.0 - not released yet (MINOR) - BRD batch 1 (change CHG-DPDP-20261221-001, 21 Dec 2026)

`released` is not set. This entry does not say that anything has been deployed, migrated or tested on a live system. Nothing in this batch was run against any database.

**Why.** The owner approved, on 21 Dec 2026, the first batch of the gaps between the DPDP BRD and this product (review: audit-reports `DPDP-BRD-GAP.md`, section 5 P1 items 9, 6, 7 and 1). Four small items: (1) a consent-link token is stored as a hash, not as the plain token, (2) the Grievance Officer has a designation, (3) a grievance gets a 30-day internal target when the caller gives none, (4) the Monday digest is proposed to move to 09:00 IST.

**What.**
- **Item 3, grievance officer target (app code, tested).** `dpdp-app/src/lib/icp-prove.ts:41` `GRIEVANCE_OFFICER_TARGET_DAYS = 30`; `:47` `grievanceOfficerDueOn(receivedOn, given)`: the caller's date when given, else receivedOn plus 30 days, and a malformed date throws. `dpdp-app/src/lib/api.ts:189-196` `logRequest` adds `officerDueOn` to the grievance request it sends. `dpdp-app/src/lib/icp-prove-mock.ts:175` and `:183` return it from the offline mock. The 90-day date stays the statutory clock.
- **Item 1, consent token as a hash (proposed migration 0765).** `db/pending-migrations/0765_dpdp_consent_token_hash.sql`: defines `dpdp.token_sha256` (same rule as `dpdp.email_token_hash` in 0606), adds `consent_token.token_hash`, fills it for existing rows (`:40`), adds a unique index (`:45`), and switches the two readers that looked links up by plain token (`:51` preview, `:106` single answer) to the hash. Single use is unchanged (`:128`, `acted_at`). The plain token is NOT cleared in this batch (see Not done).
- **Item 2, Grievance Officer designation (proposed migration 0766).** `db/pending-migrations/0766_dpdp_grievance_officer_designation.sql:14`: an optional `designation` column with a 2 to 120 character rule.
- **Item 4, Monday digest at 09:00 IST (proposed migration 0767, DO NOT APPLY).** `db/pending-migrations/0767_dpdp_monday_digest_0900_ist.sql:16` (marked), `:28` moves `dpdp-monday-digest` to `30 3 * * 1` (03:30 UTC Monday = 09:00 IST); `:32` moves `dpdp-monday-retry` to `30 4,6,9 * * 1`. The retries must move with the digest, or the 01:30 UTC retry would send the digest at 07:00 IST.
- **Fix round 2 (audit of PR 59, change CHG-DPDP-20261221-001, no version bump).** (M1) `0765` now stores only the hash: the plain `token` column is made nullable, existing plain tokens are cleared after their hash is filled, and a `consent_token_keep_hash_only` trigger hashes and drops any plain token on insert or update. (M2) The 30-day target is now set by the database: new `0769_dpdp_grievance_officer_target_30_days.sql` (+ down) sets `dpdp.grievance.officer_target_at` = `received_at` + 30 days by trigger, and the browser helper `grievanceOfficerDueOn` refuses a date more than 30 days out. The live `dpdp_icp_request_log` function (compliance-tracker drizzle/0762) is outside this repo and still ignores `officerDueOn`. (M3) Events written by `0764` no longer carry an e-mail address in the summary or actor label (role labels and membership ids instead), so erasure leaves none in `dpdp.event`. (Minor) `0764` and `0768` forward files now start with `\set ON_ERROR_STOP on`. Tests: `dpdp-app/src/lib/dpdp-brd-batch1.test.ts` (describe "fix round 2"), `db/tests/0765_0769_assertions.sql`, `db/tests/0764_invite_pending_approval.test.sql` section 17; `db/tests/run-chain.sh` now applies 0765 and 0769.
- **Down files** for all three: `db/pending-migrations/down/0765_dpdp_consent_token_hash.down.sql` (puts back the two plain-token readers; keeps the hash column because 0752 reads it), `down/0766_...down.sql:12` (drops the column), `down/0767_...down.sql:10` and `:14` (restore `30 0 * * 1` and `30 1,3,6 * * 1`).
- **Version 0.4.0** in `dpdp-app/package.json`, `dpdp-app/public/version.json`, `dpdp-app/src/lib/public-surface.mjs`, `dpdp-app/functions/api/status/_health.ts`, `dpdp-app/scripts/site-health.mjs`, the footer line on every served page, and `KNOWLEDGE-MAP.md:15`. `dpdp-app/src/lib/release-0-2-2.test.ts` pins are moved to 0.4.0 with them.

**Tests.** `dpdp-app/src/lib/dpdp-brd-batch1.test.ts` covers the 30-day helper (including month, year and leap-day rollover and malformed dates), the `logRequest` wiring, the mock, the text of the three migrations and their down files (including that 0767 moves the retries too), and the 0.4.0 pins. These tests have not run yet: the first run is the CI run on the PR.

**Not verified.** The SQL is not run against Postgres. The reader functions in 0765 are copies of the reference copies in `db/reference-migrations-from-compliance-tracker/` (0725 and 0609), which were taken on 3 Nov 2026; the live database may hold newer versions. `dpdp.token_sha256` is called by 0752 but is not defined anywhere in this repo.

**Not done (listed so they are not mistaken for done).**
- The writer that mints consent tokens is in compliance-tracker, not in this repo. Since fix round 2, 0765 hashes a plain token inside the database (trigger), so that writer works unchanged and no plain token is stored; it can still be switched to send only the hash.
- (Superseded by fix round 2: 0765 now clears the plain token on existing rows. That step is irreversible, so it is in the owner's approval of 0765.)
- The display of the Grievance Officer designation: no screen or function in this repo shows a tenant's officer from the database (the AI-link payload in `db/reference-migrations-from-compliance-tracker/0720_dpdp_ai_link_hide_emails_default.sql:194` is built by a function that lives in compliance-tracker). The VERIDIAN contact page names the company officer; its designation is an owner fact that was not supplied.
- The grievance officer target is only stored once compliance-tracker's `dpdp_icp_request_log` reads `p.officerDueOn`. Today the database ignores the extra key.
- Migration numbering: `db/reference-migrations-from-compliance-tracker/README.md` says the numbers belong to one global sequence owned by compliance-tracker. The 0765 to 0767 numbers follow the owner's instruction and need that owner's confirmation.
- Version: PR 55 (0.3.2) merges first; this batch is rebased on it and moved from 0.3.0 to 0.4.0 (MINOR). Migrations 0765 to 0767 stay reserved for this PR (0768 is PR 55's).

## 0.3.2 - 21 Dec 2026 (PATCH) - renumber the app_runtime migration to 0768; receipt decision recorded

`not released`: not merged, not deployed. Apply migrations 0764 and 0768 before this app goes live: see `docs/invite-approval-deploy-order.md`.

- what: the app_runtime write-revoke migration is renumbered from 0765 to 0768. Its SQL body is unchanged: app_runtime still loses INSERT, UPDATE and DELETE on `dpdp.membership`, and SELECT stays.
- what: owner decision of 21 Dec 2026 (finding MJ-5): when an organisation's only owner is pending, the payment receipt is sent to that pending owner now. NOT built in 0.3.2. The recipient is chosen inside `dpdp_timer_invoice_details` (0764 section 10, ACTIVE owners only); changing it is a schema change, which was not made. Until then, `supabase/functions/dpdp-pay/index.ts:325` still skips the receipt when the only owner is pending.
- where: `db/pending-migrations/0768_dpdp_membership_app_runtime_no_write.sql` and its down file; `db/tests/0768_rollback_checks.sql`; `db/tests/run-chain.sh`; `docs/invite-approval-deploy-order.md`; the 0764 test file headers.
- version: 0.3.2 in `public/version.json`, `package.json`, `functions/api/status/_health.ts`, `src/lib/public-surface.mjs`, the page footers, `src/lib/release-0-2-2.test.ts` and `KNOWLEDGE-MAP.md`.
- tests: no new test. No CI job runs `supabase/functions/dpdp-pay` (no workflow refers to it). The database checks in `db/tests/0764_invite_pending_approval.test.sql` run in `dpdp-db-invite-tests` (lean on each pull request; full only when started by hand). The app checks run in the `dpdp-app` workflow.
- not changed (open): the MJ-5 build (above); owner-invitation trust (owner action: Supabase Auth e-mail confirmation).

## 0.3.1 - 21 Dec 2026 (PATCH) - audit round 6 fixes to the 0.3.0 invite approval change

`not released`: not merged, not deployed. Round 6 of the DPDP-A5 and DPDP-B5 audits (both FAIL on head 080b17cd). Needs migrations 0764 and 0768 applied by the owner before this app goes live: see `docs/invite-approval-deploy-order.md`.

- what: the AI link's job rows (`dpdp__ai_link_job_rows`, 0764 section 14) never show a PENDING assignee's e-mail. With hide-emails off, an ACTIVE assignee's e-mail still shows (the owner's setting, `0720_dpdp_ai_link_hide_emails_default.sql:13`).
- what: app_runtime loses INSERT, UPDATE and DELETE on `dpdp.membership` (migration 0768; SELECT stays). No app or Edge Function code writes the table directly, and every writer is a SECURITY DEFINER function (the scan is described in the PR description).
- where: `db/pending-migrations/0764_dpdp_invite_pending_approval.sql` (one transaction; section 7 header corrected; section 14 added); its down file (step 4d restores the 0610 job-row body); `db/pending-migrations/0768_dpdp_membership_app_runtime_no_write.sql` and its down file; `db/tests/run-chain.sh` (applies 0768 in both modes and round-trips it in full mode); `db/tests/0768_rollback_checks.sql`; `docs/invite-approval-deploy-order.md`.
- version: `public/version.json`, `package.json`, `functions/api/status/_health.ts`, `src/lib/public-surface.mjs`, the page footers and `src/lib/release-0-2-2.test.ts` (pinned to 0.3.1).
- not changed (open): receipts when the only owner is pending (`dpdp-pay/index.ts:325`; owner decision); owner-invitation trust (owner action: Supabase Auth e-mail confirmation).
- tests: `db/tests/0764_invite_pending_approval.test.sql` sections 15 and 16. The counts are in the 0.3.0 tests line below, at the 0.3.1 head.

## 0.3.0 - 20 Dec 2026 (MINOR) - invite codes and client owners need approval

`not released`: not merged, not deployed. Security fix for review DPDP-REV-1, items G1 (open invite code) and G3 (client owner active at creation); the review file is not in this repository. MINOR because a new screen was added (awaiting approval). Needs migration 0764 applied by the owner before this app goes live: see `docs/invite-approval-deploy-order.md`.

- what: a redeemed invite code creates a pending request (`dpdp_join_org_via_invite`). Owners see waiting people in the "People waiting to join" section. They approve or turn down staff requests (`dpdp_list_pending_members`, `dpdp_approve_member`, `dpdp_decline_member`), and withdraw owner invitations (`dpdp_withdraw_owner_invite`).
- what: a person who redeemed a code sees the "awaiting approval" screen (`src/components/AwaitingApproval.tsx`) during that sign-in only (`src/App.tsx:181-186`, `:232`). A later sign-in with no membership shows the open-account screen ("Open your professional account" or "Open your organisation account", `src/components/Screens.tsx:293`), as before. A pending OWNER invitee sees the awaiting screen on every sign-in while the invitation is waiting (`src/App.tsx:231-232`). A pending owner who redeems a code gets the same "waiting" answer, even when the invitation has expired. Not fixed in 0.3.0.
- what: invite codes expire 7 days after they are issued (`dpdp.org_invite.expires_at`). Codes issued before 0764 expire 7 days after 0764 is applied. `dpdp_revoke_org_invite` stops the current code at once and sets `revoked_at`; the Monday timer does not issue a replacement, so an owner issues the next code (`dpdp_my_org_invite_link`). Only an owner can see or issue the code. The Monday digest puts the code in OWNERS' e-mails only (`supabase/functions/dpdp-monday-email/render.ts`, `renderDigest`); staff e-mails have no invite line. An owner's digest carries only a live code: the Edge Function asks for it with `dpdp_timer_live_invite_code` (0764 section 11, `supabase/functions/dpdp-monday-email/index.ts:353-365`), so a revoked or expired code is not sent.
- what: `dpdp_invite_owner` lets an owner invite a pending owner into an existing organisation (14 days, no e-mail is sent). No screen calls it in 0.3.0.
- what: a person whose staff request was declined is pending again when they ask again with a live code (their old row is re-opened). The join refuses a revoked OWNER row with a code, including an owner invitation an owner withdrew (`dpdp_join_org_via_invite`, 0764 section 3); that person needs a new owner invitation (`dpdp_invite_owner`).
- what: the owner e-mail given to `dpdp_create_client_org` is a pending owner with `can_sign` false, for 14 days. `dpdp_accept_owner_invite` makes that person active and able to sign.
- what: invoice and receipt e-mails (`dpdp_timer_invoice_details`) are addressed to the oldest ACTIVE owner, one row per payment (a pending owner is never chosen). An organisation with NO active owner gets no receipt or invoice e-mail: `supabase/functions/dpdp-pay/index.ts:325` returns without sending, and `supabase/functions/dpdp-invoice-email/index.ts:140` answers 404. Those two functions are not changed in 0.3.0. This is a REGRESSION from 0.2.10 when an organisation's only owner row is pending (before 0764 owner rows were always active): no receipt is sent and nothing is recorded. The receipt is SKIPPED, not held: nothing queues or retries it, so it is lost until someone sends it by hand. Owner decision, not yet made (the PR keeps the skip; no safe fallback is implemented): see `docs/invite-approval-deploy-order.md`, "Receipts and invoices".
- what: at most 50 requests or live owner invitations wait per organisation. Expired owner invitations do not count. Anyone holding a live code can fill the 50 slots until an owner clears them.
- what: the AI-link "people" list (`dpdp_ai_link_register`, 0764 section 12, one filter added to the 0720 body) and the platform owner listing (`dpdp_owner_pending_claims`, 0764 section 13, one filter added to the 0735 body) show ACTIVE members only. Before this, a pending person, and with hide-emails off their e-mail, could appear there. The join also refuses a revoked code on `revoked_at` as well as on expiry (0764 section 3).
- what: `.github/workflows/dpdp-app-ci.yml` also runs when `supabase/functions/dpdp-monday-email/**` changes, so a change to the digest function starts the app tests.
- files: `db/pending-migrations/0764_dpdp_invite_pending_approval.sql` (new, not applied), its rollback in `db/pending-migrations/down/`, the test in `db/tests/`, CI in `.github/workflows/dpdp-db-invite-tests.yml`.
- how the app copes with an older database: the new calls fail because the functions are not in the database yet, and the page keeps its old behaviour (`src/components/JoinRequests.tsx` shows nothing; `src/App.tsx` falls back to the old "no membership" screen when no invitation is found).
- not changed: anonymous token RPCs (review item G5), the public policy page (G2), the mock's client-owner behaviour (`src/lib/mock-client.ts`, dev only).
- tests: `db/tests/0764_invite_pending_approval.test.sql` (DB, at the 0.3.1 head: 60 `assert_true` call sites and 43 `expect_sqlstate` call sites, one of which is the helper's self-check; `git grep -c` gives 61 and 45 lines, because each count also matches the helper definition, and the `expect_sqlstate` count also matches one message line); the rollback guard check runs in both modes of `db/tests/run-chain.sh`, and the rollback round trip in `full`; `src/lib/dpdp-monday-invite-footer.test.ts` (bun: the digest shows the join link to owners only); `src/lib/mock-client.test.ts` (the invite cases at lines 364-388 expect a pending request, not a member).

## 0.3.0 - 23 Dec 2026 (on main, PR 60) (MINOR) - typed record answers become a choice (owner UX decision OD-10, option A)

`released` 2026-12-23. Not deployed. Branch `feat/ux-od-2026-12-23-dpdp`. No migration, no database code, no payment-flow change; payments stay off.

**Why.** Owner UX standard of 23 Dec 2026, row D1 (laptop first; checkbox, radio, dropdown, and text only where needed) and rule R2. The independent UX review (finding D1 and D3) found record fields typed where the form already showed the usual answer. The owner accepted OD-10, option A: a dropdown of usual answers plus "Other (write it)", with the stored text keeping the same shape.

**What.**
- New `src/components/ChoiceOrText.tsx`: a dropdown of the usual answer(s), "Choose…" and "Other (write it)". "Other" opens a box for the firm's own words. Both controls are at least 44 px tall and each has its own accessible name.
- New `src/lib/usual-answers.ts`: one list per field, taken word for word from the placeholder the typed box showed before. No new legal category is added.
- Register (`IcpWeek.tsx`): "Where it is kept" (add a line, and classify) offers "School ERP"; "Who looks after it? (a role, not a name)" offers "Admissions office".
- Prove (`ProvePanel.tsx`): "Where the original is kept" offers "Admin office, cabinet 3".
- Guide text for the "where the original is kept" message now says to pick the usual answer or "Other (write it)" (`src/lib/guide/catalog.ts`).

**Stored data keeps its shape.** The same keys (`whereHeld`, `holderLabel`, `reference`) carry the same one line of text: a usual answer is stored as its own words; "Other" stores the words written. A line saved earlier with other words opens on "Other (write it)" with those words in the box.

**Not built (owner decision needed).** "Why do you hold it?" and "Who else receives it?" (their lists would need a legal judgement), nominee "Relationship", "Why withdraw it" and "How it was deleted, or why it is not needed" (the form shows no usual answers to draw a list from). These stay typed.

**Tests.** `src/lib/usual-answers.test.ts` (new): the lists are the old placeholders, the stored text round-trips byte for byte, older words open on "Other", the three screens use the dropdown, and the owner-decision fields are still typed. `e2e/icp-week.spec.ts`: two new tests (register choice and "Other" with reopen; Prove "Other"); the two existing Prove tests now pick "Admin office, cabinet 3" from the dropdown instead of typing it (same words stored; one extra assertion that the record shows "kept at Admin office, cabinet 3"). Version strings moved to 0.3.0 (package.json, version.json, footers, health route, `SITE_VERSION`, `release-0-2-2.test.ts`).

**Not verified.** No deploy, no live check, no browser run on the author's laptop (CI's dpdp-app-e2e job is the proof surface).


## 0.2.10 - 17 Dec 2026 (PATCH) - console prefix private; privacy and email wording

`released` 2026-12-17. Version bump only for the current head of main (59c3fa9): the changes below were already on main without a number. Wording and guard changes; no payment-flow change; payments stay off.

- /console/ kept private everywhere a private prefix is listed (see the Unreleased entry of 14 Dec below, now shipped as 0.2.10).
- Privacy page and e-mail wording corrections (PR 49, 50, 51).
- Version records updated: dpdp-app/public/version.json, dpdp-app/package.json, KNOWLEDGE-MAP.md.

## Unreleased - 2026-12-14 (PATCH, not versioned yet) - /console/ pinned private; English-default guard (CHG-DPDP-20261214-001)

`released` is not set. This entry does not say that anything has been deployed. The version number is NOT bumped here because 0.2.9 is the released version on main (PR 19, merge c4dd3f2) and the release coordinator numbers this change when it ships; the release coordinator numbers this change when it ships.

**Why.** (1) KNOWN_ISSUES item 12, switch-on precondition P-PINS: the console sign-in address was not in the private list, so robots.txt and the browser scripts did not name it. (2) DEC-PORT-018 (owner, 14 Dec 2026): English is the default language; the DPDP check was still open.

**What.**
- **/console/ is private everywhere a private prefix is listed.** `src/lib/public-surface.mjs` (flagged `reserved`: no page or function yet), `public/robots.txt` (both groups), `functions/api/_telemetry.ts` (never measured), `public/pwa.js`, `public/sw.js`, `public/rum.js`, `public/visit.js`. The sign-in and owner Functions now also send `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer` themselves, because `_headers` does not cover Function responses. The sign-in flags stay OFF; nothing new is served.
- **English-default check, with a result.** Checked on 14 Dec 2026: every served page (public, private, hidden /proof/, 404, offline and legal pages) declares lang en or en-IN, no served page has a non-English hreflang, og:locale or language dropdown, and the only Devanagari on a served page is the 139 mark. The unpublished Hindi drafts under `drafts/hi/` are not served and were not touched (no Hindi work). `visit.js` only reports the browser language to the visit beacon; it does not set the page language. No page text changed.

**Tests.** `src/lib/public-surface.test.ts`: new groups "/console/ is a pinned private prefix (P-PINS)" and "English is the default language of every served DPDP page (DEC-PORT-018)"; the private list pin is now eight prefixes. Each new check was shown to fail when its change is reverted (planted: sw.js without the prefix, robots.txt without it, a Hindi word on the terms page, lang hi on a page, the reserved flag removed). The reserved-prefix guard also fails if a page appears at public/console/ or dist/console. Full suite 1312 pass, 0 fail; `bun run build` and `bun run lint` pass.

**Not verified.** No deploy, no live check, no migration, no mail. Not audited by two independent auditors yet.

## 0.2.9 - 2026-12-12 (PATCH) - Public payment statements made true while payments are off

`released` is the date of this release record. This entry does not say that it has been deployed.

- **Pricing examples.** The plan examples on /pricing/ are labelled not yet available (monthly and yearly).
- **Receipts.** "We issue a receipt for every payment" now says "Once payments are switched on".
- **Shipping set-up wording is unchanged.** The /shipping/ sentence still says "after we have your order or payment confirmation". That is owner-only policy text; the owner ask (live and proposed wording side by side) is recorded in the registry (projects/P07/BLOCKERS.md).
- **Partner commission.** The partner page lead says commission applies once online payment is switched on (the text comes from data/veridian-facts.yaml).
- **Records (0.2.8 gaps).** This entry records the 0.2.8 changes that were not in the changelog: the firm and institution hero labels (DEC-P07-007), the pricing meta descriptions, and the version bump.
- **Partner descriptions.** The search and social descriptions on /partner/ say commission follows once online payment is switched on.
- **Console code in this tree.** The sign-in console rules and server logic (dpdp-app/src/lib/console-auth.ts, console-signin-service.ts) are merged but not reachable from any route or page.
- **Legal text is NOT changed.** Terms, privacy, subprocessors, contact and partner terms keep their present-tense Razorpay sentences (owner decision, projects/P07/BLOCKERS.md).

## 0.2.8 - 2026-12-12 (PATCH) - Payment is labelled not switched on yet in the footer, on the pricing page and on the firm and institution pages

`released` is the date of this release record. This entry does not say that it has been deployed.

- **Pricing (DEC-P07-006, PR 11).** The trial pack and online payment on /pricing/ are labelled not yet available. Wording only.
- **Footer on every copy (DEC-P07-006).** The line "Safe online payment through Razorpay." is replaced by "Online payment is not switched on yet." on all 16 copies (8 public pages and 8 app pages, including the home page). Same sentence on each.
- **llms text.** public/llms-full.txt is regenerated by the repo generator from the page text, so its 3-month price carries the same not-yet label as the firm and institution pages.
- **Legal text is NOT changed.** The present-tense Razorpay sentences in the terms, privacy, subprocessors and contact pages are an owner ask (projects/P07/BLOCKERS.md in the registry).
- **Verification.** The payment switch answers a GET with 405 (POST only), so the off state was read from code, not live. Code path: 503 not_enabled, and the app shows a calm line.

## 0.2.7 - 2026-12-11 (PATCH) - The 139 mark carries translate="no" and class "notranslate" (GATES rule 7)

`released` is the date of this release record. This entry does not say that it has been deployed.

**Why.** GATES rule 7 (owner, 2 Dec 2026, S-B2 11 Dec): the Devanagari mark must be marked `lang="hi" translate="no" class="notranslate"`. The audit found the mark in `supabase/functions/_shared/mark139.ts` had `lang` and `aria-hidden` but not `translate` or `notranslate`.

**What.**
- **Mark attributes.** `supabase/functions/_shared/mark139.ts`: the mark is now `<div class="mark139 notranslate" lang="hi" translate="no" aria-hidden="true">१३९</div>`. The class list keeps `mark139` and adds `notranslate`.
- **Same position.** The mark is still the first child of `<body>` (or the first thing in a fragment), and the text part still starts with it.
- **No doubling.** The check that stops a second mark now matches the class name `mark139` anywhere in the class list, because the class changed. Without this a body that already had the mark could be given a second one.
- **Version** 0.2.7 in `package.json`, `public/version.json`, `SITE_VERSION`, every footer, the health route, and `scripts/site-health.mjs`. The wrangler.toml fallback address is not changed.

**Tests.** `dpdp-app/src/lib/mark139-mail.test.ts`: the GATES rule 7 attributes are asserted (lang hi, translate no, class notranslate, aria-hidden, no Latin 139); a mark already in the body with the classes in another order is not doubled; existing mark assertions now match the new class. `release-0-2-2.test.ts` version pins moved to 0.2.7.
- **Pages too (audit, 12 Dec 2026).** GATES rule 7 applies on every page, not only in e-mail. The page mark now carries `class="mark139 notranslate" lang="hi" translate="no"` in every static page and in the generator source. A new test checks each page's mark. This version is not yet released, so it stays 0.2.7.

## 0.2.6 - 2026-12-11 (PATCH) - The 139 mark on the placement test mail, a strict sign-in route check, a pinned sender list

`released` is the date of this release record. This entry does not say that it has been deployed.

**Why.** Audit-A minor findings and the S-B2 review (11 Dec 2026): the inbox placement test script sent e-mail without the 139 mark; the sign-in route check passed silently when its file was missing; the sender scan read only `supabase/functions`; the sender count was a hardcoded 7.

**What.**
- **Placement test mail carries the mark.** `scripts/dpdp-inbox-placement.ts` adds the mark with `withMark139Html` and `withMark139Text` from `supabase/functions/_shared/mark139.ts`, the helpers `resendPayload` uses. The mark is first in both the HTML body and the text part. The A/B/C variants are built before marking and are unchanged. Mail behaviour changed, so PATCH.
- **Sign-in route check is strict.** `src/lib/release-0-2-3.test.ts`: a missing `supabase/functions/dpdp-auth-send-email/handler.ts` now FAILS the test, with the file name and the reason. It used to pass silently. The file is not in this tree, so the test fails until it is present (a known failure, see the PR).
- **Sender scan covers `scripts/` and pins the list.** `src/lib/mark139-mail.test.ts` reads `supabase/functions` and `scripts/` for the Resend send URL and asserts the exact list of 8 senders, replacing the hardcoded count of 7. It also checks that the placement script marks both parts.
- **Version.** 0.2.5 -> 0.2.6 (PATCH) in `package.json`, `public/version.json`, `SITE_VERSION`, every footer, the health route, `scripts/site-health.mjs` and the version-pin tests.
- **Version history of this repo, one line.** 0.2.3 (0b5289a, 3 Dec) -> 0.2.4 (09fbfb5, rupee sign and seller contact, which has no entry of its own) -> 0.2.5 (574c3cf) -> 0.2.6 (this release).

**Tests.** `bun test` in `dpdp-app` on a fresh `bun install --frozen-lockfile`, 894 tests in 61 files. Base abdfe74: 886 pass, 8 fail, 6 load errors. This release: 885 pass, 9 fail, 6 load errors. The one new failure is the sign-in route check (`dpdp-auth-send-email` missing), which fails on purpose. Build (`bun run build`): exit 0 on both.

## 0.2.5 - 2026-12-11 (PATCH) - Rupee sign, seller contact and the 139 mark in the e-mails

`released` is the date of this release record. This entry does not say that it has been deployed.

**Why.** Mail findings for release S-B2 (11 Dec 2026): the e-mails still printed "Rs" and a personal Gmail address, and the outbound mail path did not carry the 139 mark. Owner ruling (2 Dec 2026): 139 is mandatory on every e-mail, only as the Devanagari number १३९.

**What.**
- **Rupee sign.** The money helper in `supabase/functions/_shared/billing-mail.ts` and `supabase/functions/dpdp-invoice-email/index.ts` writes ₹ instead of "Rs"; the price text in the receipt and reminders uses ₹ too. Amount formatting is unchanged. The two remaining "Rs" writers are fixed too: `supabase/functions/dpdp-partner-email/render.ts` (`rupees`, the partner payout mail) and `supabase/functions/dpdp-pay/logic.ts` (`rupeesLabel`). Both now write ₹.
- **Seller contact.** The seller's place is "India" only (owner ruling X8) and the contact e-mail is `dpdp@veridian-aios.com`, the single public address approved 29 Sep 2026 (`data/veridian-facts.yaml`). The personal Gmail and the street address are gone from the receipt's `SELLER`. The receipt's phone number `+91 96503 97480` is kept: it is the `company.phone` value in `data/veridian-facts.yaml`, in a block the owner approved (`owner_approved: true`).
- **The 139 mark on outbound e-mail (new code).** `supabase/functions/_shared/mark139.ts` (new file) writes the mark (`१३९`, U+0967 U+0969 U+096F) at the TOP of every mail (this replaces the 0.2.3 wording that said mail ends with it): first child of `<body>` in the HTML part, first line of the text part. The helper adds it only once. `resendPayload` in `supabase/functions/_shared/mail-outbound.ts` applies it, so every Resend send that goes through it is marked (receipts, reminders, the AI link, audit lifecycle, invoices, Monday mail, partner mail). The inbound-mail reply path (`supabase/functions/dpdp-inbound-mail/index.ts`) applies it too. Tests: `src/lib/mark139-mail.test.ts` (new) and `src/lib/release-0-2-3.test.ts` (the mark is at the top of the text part; the auth-mail route is checked only if it exists).
- **Sign-in mail is not in this repository.** `supabase/functions/dpdp-auth-send-email` lives in `FChecklist/compliance-tracker` (main, not this repo). Its 139 mark is handled there on a separate PR (`fix/dpdp-auth-mail-139-2026-12-11`): the mark moves to the top of sign-in mail, version 0.2.4 there.
- **Version.** Bumped 0.2.4 -> 0.2.5 (PATCH). Mail behaviour changed, so the version is bumped everywhere it is tracked, the footer and the health route included. The mail code in `supabase/functions` is deployed separately.
- **Version** 0.2.5 in `package.json`, `public/version.json`, `SITE_VERSION`, every footer and the health route.

**Tests.** `bun test` in `dpdp-app`: the earlier counts for this release (823, 834 and 835 pass) were not reproduced on a fresh install and are superseded by the counts in the 0.2.6 entry (base abdfe74: 886 pass, 8 fail, 6 load errors). The "no mail says Rs" check passes. No new failures. The remaining failures are long-standing and unrelated to mail: missing folders in this tree (`drizzle/`, `src/app/dpdp/_components/`) and the missing `src/lib/dpdp-public-surface` module (OWNER-NEEDED, see the PR). Build: `tsc` fails on `src/lib/public-surface.test.ts` with TS2307 (missing `src/lib/dpdp-public-surface`), same as the base.

**S-B2 follow-up (same 0.2.5 release, no version change).** Audit of every outbound mail sender in this repo: all of them already put the mark at the top through `resendPayload` or `withMark139Text`, so no template needed moving. Tests tightened in `src/lib/mark139-mail.test.ts`: the mark must be the first element after `<body>` and the first characters of the text part, and no template may write `class="mark139"` by hand. `src/lib/public-surface.test.ts`: the import of `../../../src/lib/dpdp-public-surface` and the one test that used it (the edition-landings check) were removed, because that module is not in this public-safe copy. The same test passes (50 of 50) in `FChecklist/compliance-tracker`, where the import resolves. No other test changed. Counts at abdfe74 on a fresh install: 886 pass, 8 fail, 6 load errors. The remaining failures are missing `drizzle/` and `src/app/dpdp/_components/` folders, not code defects.

---

## 0.2.3 - 2026-12-03 (PATCH) - The Devanagari mark, the rupee sign in e-mails, kinder words for removing data

`released` is the date of this release record. This entry does not say that it has been deployed.

Adds the १३९ mark to every page and e-mail; ₹ in all e-mails; kinder words for removing data.

**Why.** Owner ruling of 2 Dec 2026 (checklist-50 rows 16 and 51, items CL-DPDP-07 and CL-DPDP-08).

**What.**
- **The mark.** The Latin "139" is replaced by the Devanagari number १३९ (U+0967 U+0969 U+096F): its own element, `lang="hi"`, `aria-hidden="true"`, class `mark139`, no link, no tooltip, no Latin "139" beside it, 8px at 55% opacity, top centre, first child of `<body>` on every served page (static pages, the Vite app shell pages, the generated home, edition and facts pages, and the frozen /original/ copy). One string, `MARK_139` in `src/lib/public-surface.mjs`, still writes the generated pages. `scripts/check-two-doors.mjs` has one narrow exception to its aria-hidden rule: class `mark139` whose whole text is exactly १३९.
- **Kinder words (CL-DPDP-08).** Signed-in screens say "delete" (the word the legal pages use) where they said "erase": My data ("Delete my data"), the Prove panel (title, hint, box labels, list names), the guide's wording for the blocked account and the matching box label, the request and outcome labels, and the evidence pack heading. What each action does is unchanged; the wire values (`erasure`, `erased`), RPC names and the guide's matchers for server messages are unchanged.
- **Version** 0.2.3 in `package.json`, `public/version.json`, `SITE_VERSION`, every footer ("Version 0.2.3") and the health route.

**Tests.** `src/lib/release-0-2-3.test.ts` (mark once in an aria-hidden element on every served page, /original/ included; the mail send points; no "erase" in user-facing text). Existing 0.2.2 tests were moved to the new mark and version.
- **E-mails** (supabase/functions, deployed separately): every mail ends with the १३९ mark once, added where mail leaves (`_shared/mark139.ts` via `resendPayload`, the inbound replies and both auth-mail routes); the invoice, partner-payout and payment labels show the rupee sign (₹) instead of "Rs". Tests: `src/lib/release-0-2-3.test.ts` checks the real send points; the mail tests that pinned the old text now expect the mark and ₹.

## 0.2.2 - 2026-12-02 (PATCH) - Legal-page fixes from the owner's rulings of 2 Dec 2026

`released` is the date of this release record. This entry does not say that it has been deployed.

**Why.** Owner rulings of 2 Dec 2026 (ops-register pending ids VP-2, VP-3, VP-4, VP-6, VP-8, VP-9 and ruling X8, binding): the public pages must not print the seller's street, building, city, state, postal code or a personal Gmail, must write money with the rupee sign, must not carry tick boxes, and every page must carry the version line, the "139" mark and a health address for monitors.

**What.**
- **Address (X8).** The seller's place is now only "India" in `data/veridian-facts.yaml`, the generated pages (/about/, /partner/terms/, the JSON-LD of every landing, `llms-full.txt`) and the hand-kept pages (terms, privacy, disclaimer, pricing, refund, shipping, contact). The public e-mail on every page is `dpdp@veridian-aios.com`; the personal Gmail is gone. The arbitration seat and the courts in the Terms and the Disclaimer now read "India" (they named Ghaziabad). The Edge Function receipt template `supabase/functions/_shared/billing-mail.ts` (a separate deploy, not shipped by this site deploy) and `src/app/disclaimer/page.tsx` carry the same change so the three stay equal.
- **Rupee sign (VP-8).** "Rs 999" is now "₹999" on every public page, in the app and in the owner screens; CSV headers of the partner statements use "(INR)" so a spreadsheet never shows wrong characters.
- **Footers (VP-2, VP-3).** The public "Test a payment (Rs 1)" link is removed, and so are the links to the retired game sites (old pages.dev addresses). The block keeps the Razorpay line and two links (Startup Coach, IT Services by Rajat Agarwal) under "More from the same maker".
- **Tick boxes (VP-4).** The "I have read the Sales Partner terms ... and I accept them" box is gone (the button now reads "Continue", the terms stay a link); the "This control really does not apply. I understand ..." box is gone (a plain sentence says it is recorded in the History). The sign-up and payment boxes (`TermsBox.tsx`, K2/K3) are NOT changed: the database refuses without them. That needs an owner decision and an Edge Function change.
- **Home claim (VP-6).** "Prove it - with an uneditable record, held by a third party for 10 years ..." is replaced by "Prove it - with a dated record of each step, kept with the firm, that stays on after the person who set it up has moved on."
- **Version line, 139 mark, health route (VP-9).** Every footer says "Version 0.2.2". The "139" mark (top centre, 6px, bold) is the first child of `<body>` on every served page (not on the frozen `/original/` copy). `GET /api/status/health` answers 200 `{"ok":true,"version":"0.2.2"}` with no secret and no database call; `scripts/site-health.mjs` now probes it.

**Where.** `data/veridian-facts.yaml`, `src/lib/public-surface.mjs`, `scripts/generate-public-facts.mjs`, `scripts/check-public-surface.mjs`, `functions/api/status/`, the hand-kept pages under `public/`, `src/components/SalesPartner.tsx`, `src/components/onepage/JobActions.tsx`, and the money strings in `src/`.

**Logic.** One facts file and one footer block still write every shared surface; the generator was extended (mark, version line, country-only address) and `--check` pins the generated pages. The build now also fails if any built page lacks the mark, names an address word or a Gmail, or writes "Rs 99".

**Input / output.** No new input. Output: the pages above; one new route.

**Tests.** `src/lib/release-0-2-2.test.ts` (address words, "Rs" money, tick boxes, the 139 mark, the version line, the health route, the removed links and claim). Existing tests were moved to the new text.

**Not changed / not verified.** No Cloudflare, DNS, Vercel or payment-switch change. Edge Functions (`dpdp-pay`, `dpdp-invoice-email`, `dpdp-partner-email`) still format money as "Rs" in e-mails: they are money code and need their own audits. The seller's phone number is still printed (the ruling names the address and the Gmail only). The legal wording is unchanged apart from the place names and still needs the owner's sign-off (gate G8). The Playwright e2e specs were edited but not run (RAM).

## 0.2.1 - 2026-12-01 (PATCH) - Search engines are told dpdp.veridian-aios.com

`released` is the date of this release record. This entry does not say that it has been deployed.

**Why.** Owner order, 1 Dec 2026: the DPDP product is at `dpdp.veridian-aios.com`, and `veridian-aios.com` and `www.veridian-aios.com` redirect to it. This settles the open item in `DEPLOY.md` section 6. The canonical tags named the redirecting apex.

**What.** Canonical, `og:url`, `og:image`, `twitter:image`, JSON-LD `@id`/`url`/`logo`, the sitemap, the `robots.txt` Sitemap line, `llms*.txt` and the facts file's `site` and `company_site` now say `https://dpdp.veridian-aios.com`. The IndexNow ping and the two canonical checks of the live smoke follow.

**Guard.** "One public host" used to refuse any address on `dpdp.`. It now refuses an address on `dpdp.` that points into a private prefix (`/app/`, `/act/`, `/unsubscribe/`, `/copy/`, `/p/`, `/ai/`). The legacy `app.` host is still refused everywhere, and tests also refuse indexing tags that name the old apex.

**Not changed.** No Cloudflare redirect or setting. Sign-in, magic-link, payment-return, AI work link and e-mail link addresses (they use `SITE_ORIGIN` or their own constants, not `PUBLIC_ORIGIN`). The share link (`brand.share_url`, `https://veridian-aios.com/`), which redirects and keeps `?ref=`. The visible "Website" line in the Disclaimer. `scripts/site-health.mjs` and the live-smoke workflow's apex run. Payment-test links.

**Tests.** The pinned host tests were moved to the new value.

## 0.2.0 - 2026-11-30 (MINOR) - Home message and logo on top of main

`released` is the date of this release record. This entry does not say that it has been deployed.

**What.**
- **Home message** for firms (owner orders 24, 25 and 28 Nov): DPDP is regular data hygiene, Discover / Decide / Do, the two Partner kinds, one way in ("Become a partner firm"). The organisation-direct door stays hidden behind `ORG_DIRECT_ENABLED`.
- **Gentler wording** (audit of PR 2219): firms "can help" in place of "will be needed"; no statement that a client cannot confirm its own work or that the first talk is easy.
- **Logo:** new shield mark (option C; options A and B kept in `brand/logo-options/`) in `logo.svg`, `logo-mark.svg`, `logo.png`, `og-image.png`, the favicons, the touch icon and the app icons.
- **Address:** PR 2219 proposed naming `veridian-aios.com` as the main address. That is withdrawn: on 30 Nov that host answered 301 to `dpdp.veridian-aios.com`. Canonical tags still name the apex, as main has them (open owner decision, see `DEPLOY.md` section 6).
- **Facts file:** `data/veridian-facts.yaml` is main's version 2 with one change (the home page's one-line summary for `llms.txt`): its first sentence names `dpdp.veridian-aios.com`, and main's corrected claims are kept ("Each control names the law it comes from ... or is marked as good practice"). PR 2219's version 3 is not carried over.
- **Weekly screens:** main's Identify, Classify, Prove screens are the weekly routine in the app. The earlier Discover / Decide / Do app panel and its draft migration 0760 are removed. The home page still uses the words Discover, Decide, Do (open owner decision).
- **Also carried from the same branch line, not on main before:** firm and client dashboards, the Moneypenny chat mount point, and the optional mail pass-through in `dpdp-inbound-mail` (off unless `MARKETING_FORWARD_TO` is set).
- **Sign-in and payment code:** as on main.

- **Organisation sign-up is closed while `ORG_DIRECT_ENABLED` is false:** the app refuses to open an organisation account; `/dpdp-institution/` answers 302 and `/dpdp-institutions` 301 to `/partner/`; the page is `noindex` and left out of the sitemap and `llms` files. An organisation link now shows a note and the professional choice, not a ready Firm form.
- **Organisation offer removed from public text:** the Organisation row on `/pricing/` (existing organisation accounts see their price in the app), the link on the 404 page, and the home summary in `llms.txt`.
- **Home page sections removed** (with their tests): the sample DPDP file card, the tagline band, "All your questions", the firm contact block and the two-door chooser.
- **Dashboards:** "Done this week" is now "All three steps done" (it was never limited to a week). The Age column and "Oldest pending" show for a firm only when the data has a date (the server sends none today); the home page no longer says the firm sees how old each item is.
- **Wording:** no mention of an e-mail invitation (nothing is e-mailed when a client is added).
- **Live smoke check** follows the switch and the new home headline.
- **Mail pass-through** (Edge Function, not shipped by the site deploy): only the webhook forwards, never the reconcile job; the copy says it is plain text and names attachments it leaves out.

**Why.** PR 2219 failed audit: it sat on an already-merged base and lacked main's corrections and weekly screens.

Audit of PR 2222 (head `bd1931013`) is the source of the organisation, dashboard, invitation, smoke and mail points above.

**Tests.** The unit and mock end-to-end checks run in CI on the pull request.

## 0.1.0 - 2026-11-28 (MINOR) - Home page speaks to CA, CS, audit and law firms

**What.** The home page hero and the sections below it were rewritten in firm language.
- Hero: new short headline, a subline that keeps the "not an IT problem, regular data hygiene, apart from the IT team" idea, and two buttons: "Become a partner firm" (/partner/) and "See how it works" (#how).
- New section "Why CA, CS, audit and law firms will be needed to Discover. Decide. Do." (5 cards; reworded in 0.2.0).
- New section "How it can evolve a practice and add another service" (5 cards, a link to /pricing/, and the partner button).
- Kept: nav, Free AI assistant, Sales Partner, Sign in, the three words Discover / Decide / Do, the weekly text, the 3 steps, the two Partner kinds, the Terms line.

**Why.** Owner order, 28 Nov 2026: the whole message should speak to CA, CS, audit and law firms (the Partner door).

**Where.** `src/lib/home-copy.mjs` (all copy), rendered by `scripts/generate-home.mjs` into `index.html` between the `home-firm-first` markers; `src/home.css` (styles at the end); `public/llms-full.txt` (regenerated); `public/version.json` (new); `package.json` version.

**How.** Edit the copy module, run `node scripts/generate-home.mjs` and `node scripts/generate-public-facts.mjs`. The hero rewrite of 28 Nov itself added no script, image, font or dependency (the logo images changed separately, see 0.2.0). Page weight grows by a few kilobytes of text and 14 lines of CSS.

**Logic.** Every claim is taken from the product as it is: each client is added by name and followed in one place (no client e-mail is sent today, so none is claimed); nothing to install and no client system connected; a dated record at each step; plans priced by client count (shown on /pricing/, no amount printed on the home page); VERIDIAN keeps the record and the firm gives professional judgement. Left out on purpose, because the repo does not support it: white-label, any fee amount, any commission figure, any certification promise, any legal duty to audit. House rules kept: no "my" or "your", sentences of 22 words or fewer, no tick box, no banned claim word, no penalty figure, no date. The hero rewrite of 28 Nov itself left title, meta description, Open Graph and JSON-LD as they were on its branch.

**Input.** Owner order and the copy in `HOME_COPY`.

**Output.** Home page HTML (static), `llms-full.txt`, `version.json`.

**Tests.** `bun test --isolate src/lib` (home-copy.test.ts rewritten for the new copy; public-surface.test.ts h1, button and link allow-list updated); e2e specs `home-firm-first` and `agent-by-role` updated for the new h1 and button names (run after a mock build, not run on the boss laptop). Static checks: HTML tag balance, link targets, colour contrast of the new CSS (same tokens as the existing sections).

### 0.1.0 audit fix (28 Nov 2026, PR 2221 AUDIT: FAIL)
Copy only. Removed the false claim that each client gets an e-mail invitation (the add-client step says nothing is e-mailed yet), in the evolve card and in step 2 of "How it works". Softened two opinions: "Clients can look to...", "Many clients may look for...". Dashboard wording removed from the firm sections. Tests re-pinned.

## 0.0.1 - before 2026-11-28

Firm-first home page (home-message branch, 25 Nov 2026). Not versioned until now.
