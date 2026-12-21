# Invite codes and owner approval: deploy order (P07 DPDP, app 0.3.1)

Status: not released. The change is in a pull request. It is not merged, not deployed, and not applied to any database.

## What the change does

- A join with an invite code creates a pending request. The person has no access until an owner approves it. A pending owner who redeems a code gets the same "waiting" answer (`pending: true`), even if the owner invitation has expired (0764 section 3, `dpdp_join_org_via_invite`, `db/pending-migrations/0764_dpdp_invite_pending_approval.sql:182`).
- New invite codes expire 7 days after they are issued. Codes that exist when 0764 is applied get an expiry 7 days after that moment (0764 section 1). A code already e-mailed stops working then. The Monday timer issues a new code once the old one has expired.
- Only an owner can see, issue or re-issue the invite code (`dpdp_my_org_invite_link`). An owner can revoke it (`dpdp_revoke_org_invite`). A revoked code is not replaced by the Monday timer (0764 section 9); an owner issues the next one.
- The Monday digest carries the code, but only owners get it. The digest is built for ACTIVE members only (`dpdp.build_monday_digests`, `db/reference-migrations-from-compliance-tracker/0657_dpdp_wo016_step2_invite_and_link_personalization.sql:402`). The renderer adds the invite line only to owner digests (`supabase/functions/dpdp-monday-email/render.ts:739`), so staff digests have no invite line. Before this change every active member got the code in the digest. The code in an owner's digest is the live one only: a revoked code, or one past its expiry, is not sent. The digest SQL still returns the stored code, so the Edge Function asks for the live code separately (`dpdp_timer_live_invite_code`, 0764 section 11) and uses that value (`supabase/functions/dpdp-monday-email/index.ts:353-365`). If that call fails, no digest gets an invite line that week.
- An owner e-mail given when a firm creates a client is a pending owner (`dpdp__create_client_org_core`, 0764 section 7). It is accepted after the invitee signs in (`dpdp_accept_owner_invite`). It expires 14 days after it was sent. The owner who sent it can withdraw it.
- An owner can invite a pending owner into an EXISTING organisation with `dpdp_invite_owner(p_org_id, p_email)` (0764 section 8c). It sends no e-mail. It refuses an active member and a person already waiting as staff. It refuses a second live invitation to the same address. It re-opens an expired invitation or a revoked row as a pending owner with a new 14-day window. No app screen calls it in this PR (see "Not in this change").
- At most 50 requests and live owner invitations can wait in one organisation. Owner invitations older than 14 days do not count. A join beyond that is refused. The count is taken under a transaction lock for the organisation, so two joins or invitations at the same moment are counted one after the other.
- Invoice and receipt details go to the oldest ACTIVE owner of the organisation (0764 section 10). See "Receipts and invoices" below.
- No per-IP or per-account rate limit is added to code redemption. The limit is the 50-waiting cap per organisation.
- A revoked code is refused by the join on `revoked_at` as well as on its expiry (0764 section 3, `db/pending-migrations/0764_dpdp_invite_pending_approval.sql:168`). Revoke sets both (section 6).
- The AI link's "people" list (`dpdp_ai_link_register`, 0764 section 12) and the platform owner listing (`dpdp_owner_pending_claims`, 0764 section 13) show ACTIVE members only. Before this change the AI link listed pending people, with their e-mail when hide-emails was off (`0720_dpdp_ai_link_hide_emails_default.sql:170-175`), and the platform owner listing could show a pending owner's e-mail (`0735_dpdp_test_live_mode_profile_capture.sql:555-578`).
- The AI link's job rows (`dpdp__ai_link_job_rows`, 0764 section 14) never show a PENDING assignee's e-mail. Before this change they did when hide-emails was off (`0610_dpdp_wo013_ai_work_link.sql:259`). With hide-emails off, an ACTIVE assignee's e-mail still shows. That is the owner's setting, and hide-emails is on by default (`0720_dpdp_ai_link_hide_emails_default.sql:13`).
- Migration 0768 removes INSERT, UPDATE and DELETE on `dpdp.membership` from the `app_runtime` role. SELECT stays. Before it, migration 0415 gave `app_runtime` all four (`0415_dpdp_phase1_schema.sql:632-641`), and the table has no row-level security (the list at `:585-596` leaves it out). See "Direct table grant" under Known gaps.

The database parts are `db/pending-migrations/0764_dpdp_invite_pending_approval.sql` (rollback: `db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`) and `db/pending-migrations/0768_dpdp_membership_app_runtime_no_write.sql` (rollback: `db/pending-migrations/down/0768_dpdp_membership_app_runtime_no_write.down.sql`).

## Trust assumption: who can accept an owner invitation

`dpdp_accept_owner_invite` and `dpdp_my_pending_owner_invites` identify the caller by the e-mail in the signed-in token (`auth.jwt() ->> 'email'`, through `dpdp__caller_identity_id`, `db/reference-migrations-from-compliance-tracker/0604_dpdp_wo011_step2_browser_rpc.sql:32-46`). The app signs people in by e-mail one-time code (`dpdp-app/src/App.tsx:302`). That proves control of the mailbox only if the Supabase project does not let someone create an account with an e-mail they do not control.

The public anon key can call Supabase's auth API directly, so the app's sign-in screen is not the only path. `supabase/config.toml` is not in this repository, so this repository cannot show the setting.

**Code check: none (review IN-1).** The functions read the e-mail from the token and do not check whether it was confirmed. A code check was not added, because the repository has no source for the confirmation state (the Auth settings are not in it), so any check written in code would be a guess. This is an OWNER ACTION, not a code fix.

**OWNER ACTION (before step 4):** in the Supabase project's Auth settings, confirm (a) that e-mail confirmation is required on every sign-up path, and (b) that password sign-up is disabled, or that it also requires confirmation. If either is not so, a person can sign up with a typed address and accept an owner invitation sent to that address. Do not apply 0764 until this is confirmed.

## Where migration 0764 belongs

Migrations live in the one global sequence in `FChecklist/compliance-tracker`, folder `drizzle/`. The next free number is 0764: the highest file there is `0763_dpdp_icp_monday_block.sql` (checked with the GitHub API on 20 Dec 2026). The owner decides whether the file is copied into `drizzle/` as `0764_dpdp_invite_pending_approval.sql` when the PR is approved. The copy in this repository is a reference only. The same applies to 0768. Numbers 0768 to 0767 are reserved for another change (PR 56), so 0768 is not the next number after 0764 in that folder.

## Which workflow deploys the app

- In this repository (`veridian-dpdp`), `.github/workflows/dpdp-app-deploy.yml` runs only when started by hand (`workflow_dispatch`). Merging this PR deploys nothing.
- In `FChecklist/compliance-tracker`, the copy of `dpdp-app-deploy.yml` runs on every push to `main` that changes `dpdp-app/**`. Its header says the job does nothing until the Cloudflare secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and the build variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) are set in that repository. OWNER ACTION: check whether they are set in compliance-tracker before any merge. The root `CHANGELOG.md` says the live site deploys from compliance-tracker. If they are set, merging this change into compliance-tracker deploys app 0.3.1 there.

## Order of steps (owner only)

1. Review and approve this PR. Merging it changes no database and deploys nothing. Merge it only if you accept the order below: apply 0764 and 0768 (step 4) before app 0.3.1 is deployed (step 6). Do not merge it until the audit gate has passed. In FChecklist/compliance-tracker, a push to `main` that changes `dpdp-app/**` can deploy the app (see "Which workflow deploys the app").
2. Take the rollback point: note the current app version (0.2.10) and the Cloudflare deployment that serves it.
3. Read-only pre-check on the live project, before applying anything. In the SQL editor, run `pg_get_functiondef` for the eight existing functions that 0764 replaces (`dpdp_my_org_invite_link`, `dpdp_join_org_via_invite`, `dpdp_timer_ensure_link_codes`, `dpdp__create_client_org_core`, `dpdp_timer_invoice_details`, `dpdp_ai_link_register`, `dpdp_owner_pending_claims`, `dpdp__ai_link_job_rows`) and compare the bodies with the reference copies in `db/reference-migrations-from-compliance-tracker/` (0657, 0609, 0660, 0720, 0735, 0610). Then check:
   - `dpdp.org_invite` has no `expires_at` and no `revoked_at` column yet;
   - the values allowed for `dpdp.membership.state` include `pending` (type `dpdp.membership_state`);
   - `dpdp.identity_email` exists;
   - none of the nine new names exists yet (`dpdp_list_pending_members`, `dpdp_approve_member`, `dpdp_decline_member`, `dpdp_revoke_org_invite`, `dpdp_my_pending_owner_invites`, `dpdp_accept_owner_invite`, `dpdp_withdraw_owner_invite`, `dpdp_invite_owner`, `dpdp_timer_live_invite_code`).
   If a body differs from the reference copy, stop and ask for a new review. Live tables made with `db:push` (migration 0721 notes) have no migration file, so drift is possible.
   The Auth settings check in "Trust assumption" above is part of this step.
4. Apply 0764, then 0768, to the live project. OWNER ACTION: apply them only after the approval in step 1 and the Auth check in "Trust assumption". Run each file once, with psql, not in an SQL editor. Each file runs in one transaction (`begin` ... `commit`):

   ```
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/pending-migrations/0764_dpdp_invite_pending_approval.sql
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/pending-migrations/0768_dpdp_membership_app_runtime_no_write.sql
   ```

   Then run this read-only query. Expected: `codes_without_expiry` = 0, `new_functions` = 9, `app_runtime_can_write_membership` = false. If a value differs, stop and ask for a new review.

   ```sql
   select
     (select count(*) from dpdp.org_invite where expires_at is null) as codes_without_expiry,
     (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('dpdp_list_pending_members', 'dpdp_approve_member', 'dpdp_decline_member', 'dpdp_revoke_org_invite', 'dpdp_my_pending_owner_invites', 'dpdp_accept_owner_invite', 'dpdp_withdraw_owner_invite', 'dpdp_invite_owner', 'dpdp_timer_live_invite_code')) as new_functions,
     (has_table_privilege('app_runtime', 'dpdp.membership', 'INSERT')
       or has_table_privilege('app_runtime', 'dpdp.membership', 'UPDATE')
       or has_table_privilege('app_runtime', 'dpdp.membership', 'DELETE')) as app_runtime_can_write_membership;
   ```

4a. **Deploy the Edge Function `dpdp-monday-email` by hand.** OWNER ACTION: run `supabase functions deploy dpdp-monday-email --no-verify-jwt` (`supabase/functions/dpdp-monday-email/README.md:70`). No workflow in this repository deploys Edge Functions. Do it right after step 4 and before the next Monday digest run. Either order with 0764 is safe. Before 0764 the new call fails, and no owner digest carries an invite line that week (`supabase/functions/dpdp-monday-email/index.ts:360-363`). After 0764 the digest carries only live codes. Without this deploy the old function keeps sending the stored code, revoked or not.

5. Owner review of people already admitted. Before the deploy, run this read-only query. It lists people admitted through the open code before this change.

   ```sql
   select m.org_id, i.primary_email, m.level, m.created_at
   from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id
   where m.state = 'active' and m.level = 'staff' and m.joined_via = 'invited'
   order by m.org_id, m.created_at;
   ```

   This PR does not remove them. No function or screen in this change removes an active member. The reference copies have one function that sets a membership to `revoked` outside 0764: `dpdp.erase_person` (`0752_dpdp_own_rights.sql:267, :291`), used for a person's erasure. The org-wide offboarding in 0724 is run by platform operators and ends a whole organisation. So removing one admitted person is a database change the owner makes, or a later change. The owner decides each row.

6. Deploy app 0.3.1, through the compliance-tracker workflow above, or by hand. The hand procedure below is written from the workflow's own commands. It was NOT run for this PR (UNVERIFIED until the owner runs it):
   a. Start from a clean checkout of the exact commit to deploy, and work in `dpdp-app/`. Do not build from a copy with local changes.
   b. `bun install --frozen-lockfile`
   c. `VITE_SUPABASE_URL=<public project URL> VITE_SUPABASE_ANON_KEY=<public anon key> bun run build`. Only the public URL and the anon key go in. Never the service_role key.
   d. `node scripts/scan-bundle.mjs`. It must pass; it refuses a build that contains the service_role key.
   e. `npx wrangler@3 pages deploy dist --project-name=veridian-dpdp-app --branch=main --commit-dirty=true`, with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` set in the environment. Never write them into a file or paste them into a chat. Vercel is never used (`dpdp-app/DEPLOY.md`).
   Steps b to e are the commands of the workflow's steps 'Build', 'Bundle key scan' and 'Deploy' (`.github/workflows/dpdp-app-deploy.yml`).
7. Check the live site: `/version.json` shows 0.3.1. A test owner sees "People waiting to join". A staff member does not see the invite link anywhere in the app or in the Monday e-mail. As an owner, check the Monday e-mail: after you revoke the code (`dpdp_revoke_org_invite`), the next digest has no invite line, and a staff digest never has one (`render.ts:739`). Check the function log for no `dpdp_timer_live_invite_code failed` line.

### Why the order matters

- Merging before 0764 is applied deploys nothing and changes no database. The app is not deployed until step 6.
- Applying 0764 before app 0.3.1 is live leaves a gap. Requests wait as pending, but the 0.2.10 app has no approve screen and the invitee has no accept screen until 0.3.1 is deployed. Nothing is granted in that window.
- Before 0764 is applied, the app's new calls fail because the functions do not exist. The old join still makes an ACTIVE member until 0764 is applied.
- 0768 changes only the `app_runtime` role's table grants. The app calls RPCs only (`dpdp-app/src/lib/api.ts` uses `.rpc(`), and its one table-style call is a storage upload (`dpdp-app/src/lib/client.ts:59`), so 0768 changes nothing the 0.2.10 app does.

## Receipts and invoices

- **Regression from 0.2.10 (owner decision needed).** Invoice and receipt details (`dpdp_timer_invoice_details`, 0764 section 10) pick the oldest ACTIVE owner. Before 0764 every owner row was active from creation, so a payment always had an owner to go to. Now an owner who is still pending gets no receipt. If an organisation's only owner row is pending (a client created by a firm, or an invitation not yet accepted), `ownerEmail` is null. Then `supabase/functions/dpdp-pay/index.ts:325` returns without sending and without recording anything, and `supabase/functions/dpdp-invoice-email/index.ts:140` answers 404 "no owner on file" to the admin caller. Those two functions are not changed here.
- **Owner decision, NOT made and NOT implemented in this PR.** Today the receipt is SKIPPED, not held: `dpdp-pay/index.ts:325` returns before `dpdp_timer_record_email_send`, so nothing is queued or recorded, and nothing retries it. The receipt is lost unless someone sends it by hand (the admin invoice call returns 404 for the same reason, and no app screen re-sends an invoice). The owner chooses one of these:
  1. **Hold, then send when an active owner exists (keeps the receipt).** Record the receipt as due for the organisation and send it once an active owner exists. This needs (a) a new status in the e-mail send table, whose check allows only `queued`, `sent`, `dry_run` and `failed` (`db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql:76`), and `dpdp_timer_record_email_send` accepts only `queued` or `dry_run` (0606:588-589); (b) a sender that runs when an owner is approved or on the Monday timer; and (c) tests for both, because no test in CI runs `dpdp-pay/index.ts`. That is more than a small, testable change, so it is not made here.
  2. **Send the receipt to the pending owner now.** This needs no schema change, but it e-mails a payment receipt to someone who has not yet accepted the owner invitation.
  Keeping the current behaviour (the receipt is skipped and is lost unless someone sends it by hand) stays in place until the owner decides. A fallback to another address on file is not implemented either: the repository defines no such address.
- Until an owner is active again, the organisation gets no receipt. Owners can be lost in two ways: an owner invitation is withdrawn or expires, and no owner exists for an organisation created before any owner row was made.
- Owner invitations to an existing organisation can now be sent with `dpdp_invite_owner` (a database call; no app screen yet). Until the invitee accepts, the organisation has no active owner.

## Rollback

1. Roll the app back to 0.2.10.
2. Clear the waiting list: an owner approves or turns down each pending staff request, and withdraws each pending owner invitation ("Withdraw invitation" in the app). Each rollback file stops while any pending row exists.
3. Roll back 0768 with psql. This restores INSERT, UPDATE and DELETE for `app_runtime`, as 0415 gave them: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/pending-migrations/down/0768_dpdp_membership_app_runtime_no_write.down.sql`. It removes the protection, so do it only if the owner decides to.
4. Roll back 0764 with psql, not in an SQL editor: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`. The file runs in one transaction and stops on the first error. Step 0 stops while any pending row exists (SQLSTATE P0001), and then nothing in the file is applied. Otherwise the file does the following, in this order:
   - deletes the expired and revoked invite codes (a live code is kept, and after the rollback it never expires);
   - restores the older bodies, each one from its reference copy (the down file's step comments name the source): `dpdp_my_org_invite_link`, `dpdp_join_org_via_invite` and `dpdp_timer_ensure_link_codes` (0657, steps 1-2); `dpdp__create_client_org_core` (0609, step 3); `dpdp_timer_invoice_details` (0660, step 4); `dpdp_ai_link_register` (0720, step 4b); `dpdp_owner_pending_claims` (0735, step 4c); `dpdp__ai_link_job_rows` (0610, step 4d);
   - drops the nine functions that 0764 added: `dpdp_list_pending_members`, `dpdp_approve_member`, `dpdp_decline_member`, `dpdp_revoke_org_invite`, `dpdp_my_pending_owner_invites`, `dpdp_accept_owner_invite`, `dpdp_withdraw_owner_invite`, `dpdp_invite_owner`, `dpdp_timer_live_invite_code`;
   - drops the `revoked_at` and `expires_at` columns of `dpdp.org_invite`.
   It activates and deletes no membership row. It does not revert the Edge Function or the app.
5. Run the read-only checks: `db/tests/0764_rollback_checks.sql` (the nine functions and both columns are gone; an expired or revoked code no longer joins; a live code joins as an active member) and `db/tests/0768_rollback_checks.sql` (INSERT, UPDATE and DELETE are granted to `app_runtime` again).

What the rollback does to people (not reversible by the rollback itself):
- The old join (restored from 0657) returns `alreadyMember: true` for any existing row, whatever its state. So a person whose request was declined or withdrawn (state `revoked`) is told "already a member", gets no access, and cannot ask again. The owner must add them by hand in the database, or the person asks an owner to do so.
- A pending owner invitation is withdrawn before the rollback (step 2), so no invitee is left pending.
- The old code join makes an ACTIVE staff member from a live code again.
- After 0768 is rolled back, `app_runtime` can write `dpdp.membership` directly again (see "Direct table grant").

Rolling back the database reopens the G1 exposure: anyone holding a live code joins as an active member again. The owner-only invite line is in the Monday e-mail renderer (`supabase/functions/dpdp-monday-email/render.ts`), and the Edge Function that calls it is `supabase/functions/dpdp-monday-email/index.ts`. The database rollback reverts neither file. After the rollback, the Edge Function's call to `dpdp_timer_live_invite_code` fails, so no owner digest carries an invite line (`index.ts:360-363`). Reverting the Edge Function is a separate step. Do it only if the change must be undone and the owner accepts that.

## Tests

- `db/tests/run-chain.sh` (lean) builds an empty Postgres database from the reference migrations, applies 0764 and 0768, and runs `db/tests/0764_invite_pending_approval.test.sql`.
- Both modes run the rollback guard check: pending staff and owner rows must make the down file stop with SQLSTATE P0001, and the step must fail. Then the guard rows are cleared. `run-chain.sh full` also runs the 0764 rollback and its checks, the 0768 rollback and its checks (`db/tests/0768_rollback_checks.sql`), and a second apply of each file (applied twice).
- The 0764 assertions cover the digest's live code (section 12a and 12c), the owner-only revoke scope (12b) and the 50-waiting cap for an owner invitation (12d). Also: 12e (a revoked code is refused by the join even with its expiry cleared), 13 (the AI link people list has no pending member), 14 (the platform owner listing shows no pending owner e-mail), 15 (app_runtime has no INSERT, UPDATE or DELETE on membership, keeps SELECT, and the approval RPC still works when the session runs as app_runtime) and 16 (the AI link job rows show no pending assignee e-mail, and an active assignee's e-mail still shows when hide-emails is off).
- `run-chain.sh` is a PARTIAL reconstruction of the live build, not the live build itself. The reference copies in this repository are not strictly replayable in filename order, so body validation is switched off while the reference chain is replayed. 0764 and 0768 are applied with validation on. The live sequence is the global `drizzle/` set in compliance-tracker, which has numbers this copy lacks. Some live tables came from `db:push` and have no migration file. A pass in CI is therefore not proof that 0764 applies to the live project. The owner's read-only pre-check (step 3) is the live check.
- The test database is stock Postgres 16. The `pg_net` and `pg_cron` lines are skipped, and `db/tests/bootstrap.sql` stands in for them. So the timer schedule is not run.
- The Monday digest rule (no invite line for non-owners) is tested by `dpdp-app/src/lib/dpdp-monday-invite-footer.test.ts`, which imports the Edge Function's own renderer. That test runs in `.github/workflows/dpdp-app-ci.yml` (`bun test`), and that workflow runs when `dpdp-app/**` or `supabase/functions/dpdp-monday-email/**` changes (its path filter, `.github/workflows/dpdp-app-ci.yml`).
- Not tested: the Edge Function wiring of the live-code check (`supabase/functions/dpdp-monday-email/index.ts:353-365`). A change to that file now starts the app CI (path filter), but no test executes `index.ts`: the renderer test imports only `render.ts`, and `dpdp-app/src/lib/mark139-mail.test.ts` reads that file's text to check its send list.
- Not tested: the legacy backfill in section 1 of 0764 (the update that gives existing codes an expiry). CI does not check its effect on live codes. Concurrent calls (the lock, and the decision races) are not tested; the lock and the `for update` locks are reasoned, not exercised.
- Not tested: `dpdp_my_clients` for an active member. The test does create obligation rows: section 7 creates a client organisation (`db/tests/0764_invite_pending_approval.test.sql:233`), and `dpdp__instantiate_obligations` (called from 0764 section 7, `db/pending-migrations/0764_dpdp_invite_pending_approval.sql:442`) gives it obligations. The only `dpdp_my_clients` check is that a pending member gets an empty list (`db/tests/0764_invite_pending_approval.test.sql:373`).

## Known gaps and disclosures

- **Owner-initiated paths that still create active members.** These paths predate this change and are owner-initiated, so they are outside the code-join path. They are not changed here.
  - `dpdp_assign_person` (`db/reference-migrations-from-compliance-tracker/0666_dpdp_page_job_controls.sql:226`, which calls `dpdp__find_or_create_membership`, insert at `0605_dpdp_wo011_step3_owner_rpc.sql:150`) creates an active staff row.
  - `dpdp_complete_owner_first_visit` (`0605:328` and `0605:350`) creates an active row.
  - `dpdp_confirm_ai_draft`, ASSIGN and ADD_PERSON (`0610_dpdp_wo013_ai_work_link.sql:1462`) creates an active staff row.
  - Self-signup `dpdp_create_my_org` makes the creator the active owner of a NEW organisation (`0655:182`, `0674:1487`). `dpdp_create_client_org` (0764 section 7) makes the firm user an active staff member of the client organisation it creates.
- **An owner can assign a job to a pending or revoked person.** `dpdp__find_or_create_membership` returns the existing row in any state (`db/reference-migrations-from-compliance-tracker/0605_dpdp_wo011_step3_owner_rpc.sql:144-148`). The person gets no access from that row, because access needs an active row. The job row shows the owner label or the role label for that person, not the e-mail (0764 section 14).
- **AI link people list (fixed in this PR, 0764 section 12).** Before this PR, `dpdp_ai_link_register`, section 'people' (`0720_dpdp_ai_link_hide_emails_default.sql:170-175`), had no state filter. So a link holder who was an owner, coordinator, Grievance Officer or CA could see a pending person, and that person's e-mail when hide-emails was off. The people query now filters `m.state = 'active'`. The rollback restores the 0720 body.
- **AI link job rows (fixed in this PR, 0764 section 14).** Before this PR, `dpdp__ai_link_job_rows` showed a PENDING assignee's e-mail in the "by" column when hide-emails was off (`0610_dpdp_wo013_ai_work_link.sql:259`). Now only an ACTIVE assignee's e-mail can appear there. The disclosed remainder: with hide-emails off (an owner's choice; the default is on, `0720_dpdp_ai_link_hide_emails_default.sql:13`), an ACTIVE member's e-mail appears in the job rows of any AI link created with hide-emails off. The rollback restores the 0610 body.
- **Expired owner invitations in the owner's list.** `dpdp_list_pending_members` still lists an expired owner invitation with a past `expiresAt` and no flag. The screen shows "Invited as owner. Waiting for them to accept (until <date>)" (`dpdp-app/src/components/JoinRequests.tsx:59-62`). The owner can withdraw it.
- **Owner invitations need no app screen.** `dpdp_invite_owner` has no button in the app in 0.3.1. An owner can call it through the database API. The refusal text in 0764 (`Ask an owner to send you an owner invitation to your e-mail address`) therefore depends on that call.
- **Refused code redemption by a removed owner.** A revoked owner row cannot be re-opened by a code (0764 section 3). An owner's invitation can re-open it (section 8c). This is an owner's decision, not a code.
- **Code sharing.** A live code is e-mailed to owners only, but anyone who holds it can join with several sign-ins. Each join is a pending request, and each pending request counts toward the 50-waiting cap. A person holding a live code can fill the 50 slots and block real requests until an owner clears them.
- **Owner paths that do not stop an active owner.** An owner can withdraw a pending invitation, but nothing in this PR removes an active owner.
- **Direct table grant on `dpdp.membership` (fixed by migration 0768, which is applied with 0764).** `dpdp.membership` has no row-level security. Migration 0415 enables RLS on a list of tables that leaves it out (`db/reference-migrations-from-compliance-tracker/0415_dpdp_phase1_schema.sql:585-596`), and its comment says membership has grants but no RLS (`:621-629`). `app_runtime` held SELECT, INSERT, UPDATE and DELETE on it (`:632-641`). So a session running as `app_runtime` could run a plain UPDATE that set a membership's `state` to `active` and its `can_sign` to `true`, without going through the approval functions. It could also DELETE a pending row and INSERT an active one. The only `can_sign` guard in the reference copies is the trigger `dpdp_membership_no_sign_at_join`, which is `BEFORE INSERT` (`0415_dpdp_phase1_schema.sql:472-483`), so it does not run on UPDATE. 0768 removes INSERT, UPDATE and DELETE and keeps SELECT. The scan behind this change (method in the PR description) found that every function that writes the table is SECURITY DEFINER, so none needs the removed grants. Still open, not changed here: `service_role` keeps its table grants (server side only); the same 0415 grant pattern applies to other `dpdp` tables; and who can log in as `app_runtime` is not in this repository.
- **Later sign-ins of a pending staff member.** A pending staff member who signs in later, after the first sign-in, sees the open-account screen ("Open your professional account" for a firm, `dpdp-app/src/components/Screens.tsx:293`), not the "awaiting approval" screen. The awaiting screen is shown on the sign-in that redeemed the code (`dpdp-app/src/App.tsx:181-186`, `:232`). Not changed here.
- **Owner trust decision when inviting an owner.** `dpdp_invite_owner` gives an existing organisation's owner access to a new owner once that person accepts with the e-mail in their signed-in token. The inviting owner decides that the person may hold owner access. Whether that e-mail is really the invitee's depends on the Auth setting in "Trust assumption" (no code check; IN-1).

## Not in this change

- The anonymous-callable functions (review item G5) are unchanged. They are out of scope for this PR.
- The public policy page (review item G2) is unchanged. It is out of scope for this PR.
- Single-use codes are not implemented. A code can be used by several people while it is live, and each use is a request that an owner decides.
- No app screen calls `dpdp_invite_owner`, and none shows the "expired" state of an owner invitation.
- Receipts and invoices are not changed. The owner decision is in "Receipts and invoices".
- The e-mail confirmation check for owner invitations is not in code. It is an owner action (see "Trust assumption").
