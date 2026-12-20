# Invite codes and owner approval: deploy order (P07 DPDP, app 0.3.0)

Status: not released. The change is in a pull request. It is not merged, not deployed, and not applied to any database.

## What the change does

- A join with an invite code creates a pending request. The person has no access until an owner approves it. A pending owner who redeems a code gets the same "waiting" answer (`pending: true`), even if the owner invitation has expired (0764 section 3, `dpdp_join_org_via_invite`, lines 164-165).
- New invite codes expire 7 days after they are issued. Codes that exist when 0764 is applied get an expiry 7 days after that moment (0764 section 1). A code already e-mailed stops working then. The Monday timer issues a new code once the old one has expired.
- Only an owner can see, issue or re-issue the invite code (`dpdp_my_org_invite_link`). An owner can revoke it (`dpdp_revoke_org_invite`). A revoked code is not replaced by the Monday timer (0764 section 9); an owner issues the next one.
- The Monday digest carries the code, but the renderer adds the invite line only to digests of ACTIVE OWNERS (`supabase/functions/dpdp-monday-email/render.ts`, `renderDigest`). Staff digests have no invite line. Before this change every active member got the code in the digest.
- An owner e-mail given when a firm creates a client is a pending owner (`dpdp__create_client_org_core`). It is accepted after the invitee signs in (`dpdp_accept_owner_invite`). It expires 14 days after it was sent. The owner who sent it can withdraw it.
- An owner can invite a pending owner into an EXISTING organisation with `dpdp_invite_owner(p_org_id, p_email)` (0764 section 8c). It sends no e-mail. It refuses an active member and a person already waiting as staff. It refuses a second live invitation to the same address. It re-opens an expired invitation or a revoked row as a pending owner with a new 14-day window. No app screen calls it in this PR (see "Not in this change").
- At most 50 requests and live owner invitations can wait in one organisation. Owner invitations older than 14 days do not count. A join beyond that is refused. The count is taken under a transaction lock for the organisation, so two joins or invitations at the same moment are counted one after the other.
- Invoice and receipt details go to the oldest ACTIVE owner of the organisation (0764 section 10). See "Receipts and invoices" below.
- No per-IP or per-account rate limit is added to code redemption. The limit is the 50-waiting cap per organisation.

The database part is `db/pending-migrations/0764_dpdp_invite_pending_approval.sql`. Its rollback is `db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`.

## Trust assumption: who can accept an owner invitation

`dpdp_accept_owner_invite` and `dpdp_my_pending_owner_invites` identify the caller by the e-mail in the signed-in token (`auth.jwt() ->> 'email'`, through `dpdp__caller_identity_id`, `db/reference-migrations-from-compliance-tracker/0604_dpdp_wo011_step2_browser_rpc.sql:32-46`). The app signs people in by e-mail one-time code (`dpdp-app/src/App.tsx:302`). That proves control of the mailbox only if the Supabase project does not let someone create an account with an e-mail they do not control.

The public anon key can call Supabase's auth API directly, so the app's sign-in screen is not the only path. `supabase/config.toml` is not in this repository, so this repository cannot show the setting.

**OWNER ACTION (before step 4):** in the Supabase project's Auth settings, confirm (a) that e-mail confirmation is required on every sign-up path, and (b) that password sign-up is disabled, or that it also requires confirmation. If either is not so, a person can sign up with a typed address and accept an owner invitation sent to that address. Do not apply 0764 until this is confirmed.

## Where migration 0764 belongs

Migrations live in the one global sequence in `FChecklist/compliance-tracker`, folder `drizzle/`. The next free number is 0764: the highest file there is `0763_dpdp_icp_monday_block.sql` (checked with the GitHub API on 20 Dec 2026). The owner decides whether the file is copied into `drizzle/` as `0764_dpdp_invite_pending_approval.sql` when the PR is approved. The copy in this repository is a reference only.

## Which workflow deploys the app

- In this repository (`veridian-dpdp`), `.github/workflows/dpdp-app-deploy.yml` runs only when started by hand (`workflow_dispatch`). Merging this PR deploys nothing.
- In `FChecklist/compliance-tracker`, the copy of `dpdp-app-deploy.yml` runs on every push to `main` that changes `dpdp-app/**`. Its header says the job does nothing until the Cloudflare secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and the build variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) are set in that repository. The owner must check whether they are set. The root `CHANGELOG.md` says the live site deploys from compliance-tracker. If they are set, merging this change into compliance-tracker deploys app 0.3.0 there.

## Order of steps (owner only)

1. Review and approve this PR. Merging it changes no database and deploys nothing. Merge it only if you accept the order below: apply 0764 (step 4) before app 0.3.0 is deployed (step 6).
2. Take the rollback point: note the current app version (0.2.10) and the Cloudflare deployment that serves it.
3. Read-only pre-check on the live project, before applying anything. In the SQL editor, run `pg_get_functiondef` for the five existing functions that 0764 replaces (`dpdp_my_org_invite_link`, `dpdp_join_org_via_invite`, `dpdp_timer_ensure_link_codes`, `dpdp__create_client_org_core`, `dpdp_timer_invoice_details`) and compare the bodies with the reference copies in `db/reference-migrations-from-compliance-tracker/` (0657, 0609, 0660). Then check:
   - `dpdp.org_invite` has no `expires_at` and no `revoked_at` column yet;
   - the values allowed for `dpdp.membership.state` include `pending` (type `dpdp.membership_state`);
   - `dpdp.identity_email` exists;
   - none of the eight new names exists yet (`dpdp_list_pending_members`, `dpdp_approve_member`, `dpdp_decline_member`, `dpdp_revoke_org_invite`, `dpdp_my_pending_owner_invites`, `dpdp_accept_owner_invite`, `dpdp_withdraw_owner_invite`, `dpdp_invite_owner`).
   If a body differs from the reference copy, stop and ask for a new review. Live tables made with `db:push` (migration 0721 notes) have no migration file, so drift is possible.
   The Auth settings check in "Trust assumption" above is part of this step.
4. Apply 0764 to the live project. Run the up file once. Then check with a read-only query that the functions exist and that `dpdp.org_invite.expires_at` has no NULL rows.
5. Owner review of people already admitted. Before the deploy, run this read-only query. It lists people admitted through the open code before this change.

   ```sql
   select m.org_id, i.primary_email, m.level, m.created_at
   from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id
   where m.state = 'active' and m.level = 'staff' and m.joined_via = 'invited'
   order by m.org_id, m.created_at;
   ```

   This PR does not remove them. No function or screen in this change removes an active member. The reference copies have one function that sets a membership to `revoked` outside 0764: `dpdp.erase_person` (`0752_dpdp_own_rights.sql:267, :291`), used for a person's erasure. The org-wide offboarding in 0724 is run by platform operators and ends a whole organisation. So removing one admitted person is a database change the owner makes, or a later change. The owner decides each row.
6. Deploy app 0.3.0 (through the compliance-tracker workflow above, or by hand).
7. Check the live site: `/version.json` shows 0.3.0. A test owner sees "People waiting to join". A staff member does not see the invite link anywhere in the app or in the Monday e-mail.

### Why the order matters

- Merging before 0764 is applied deploys nothing and changes no database. The app is not deployed until step 6.
- Applying 0764 before app 0.3.0 is live leaves a gap. Requests wait as pending, but the 0.2.10 app has no approve screen and the invitee has no accept screen until 0.3.0 is deployed. Nothing is granted in that window.
- Before 0764 is applied, the app's new calls fail because the functions do not exist. The old join still makes an ACTIVE member until 0764 is applied.

## Receipts and invoices

- Invoice and receipt details (`dpdp_timer_invoice_details`) pick the oldest active owner. If an organisation has NO active owner, nothing is sent to it: `supabase/functions/dpdp-pay/index.ts:325` returns without sending, and `supabase/functions/dpdp-invoice-email/index.ts:140` returns 404 "no owner on file". These functions are not changed here.
- Until an owner is active again, the organisation gets no receipt. Owners can be lost in two ways: an owner invitation is withdrawn or expires, and no owner exists for an organisation created before any owner row was made.
- Owner invitations to an existing organisation can now be sent with `dpdp_invite_owner` (a database call; no app screen yet). Until the invitee accepts, the organisation has no active owner.

## Rollback

1. Roll the app back to 0.2.10.
2. Clear the waiting list: an owner approves or turns down each pending staff request, and withdraws each pending owner invitation ("Withdraw invitation" in the app). The rollback stops while any pending row exists.
3. Run `db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`. Step 0 stops while any pending row exists (SQLSTATE P0001). It then deletes the expired and revoked invite codes. A live code is kept, and after the rollback it never expires. The rollback removes `dpdp_invite_owner` and the `revoked_at` column.
4. Run `db/tests/0764_rollback_checks.sql`. It checks that the eight new functions and the `expires_at` and `revoked_at` columns are gone, that a deleted code no longer joins, and that a live code joins as an active member.

What the rollback does to people (not reversible by the rollback itself):
- The old join (restored from 0657) returns `alreadyMember: true` for any existing row, whatever its state. So a person whose request was declined or withdrawn (state `revoked`) is told "already a member", gets no access, and cannot ask again. The owner must add them by hand in the database, or the person asks an owner to do so.
- A pending owner invitation is withdrawn before the rollback (step 2), so no invitee is left pending.
- The old code join makes an ACTIVE staff member from a live code again.

Rolling back the database reopens the G1 exposure: anyone holding a live code joins as an active member again. The owner-only invite line is in the Monday e-mail renderer (`supabase/functions/dpdp-monday-email/render.ts`, an Edge Function). The database rollback does not revert it; reverting that Edge Function is a separate step. Do it only if the change must be undone and the owner accepts that.

## Tests

- `db/tests/run-chain.sh` (lean) builds an empty Postgres database from the reference migrations, applies 0764 and runs `db/tests/0764_invite_pending_approval.test.sql`.
- `run-chain.sh full` also runs: the rollback fixture; a rollback guard check (pending staff and owner rows must make the rollback stop with SQLSTATE P0001, and the step must fail); the rollback; the rollback checks; and a second apply of 0764 (applied twice).
- `run-chain.sh` is a PARTIAL reconstruction of the live build, not the live build itself. The reference copies in this repository are not strictly replayable in filename order, so body validation is switched off while the reference chain is replayed. 0764 itself is applied with validation on. The live sequence is the global `drizzle/` set in compliance-tracker, which has numbers this copy lacks. Some live tables came from `db:push` and have no migration file. A pass in CI is therefore not proof that 0764 applies to the live project. The owner's read-only pre-check (step 3) is the live check.
- The test database is stock Postgres 16. The `pg_net` and `pg_cron` lines are skipped, and `db/tests/bootstrap.sql` stands in for them. So the timer schedule is not run.
- The Monday digest rule (no invite line for non-owners) is tested by `dpdp-app/src/lib/dpdp-monday-invite-footer.test.ts`, which imports the Edge Function's own renderer. That test runs in `.github/workflows/dpdp-app-ci.yml` (`bun test`).
- Not tested: the legacy backfill in section 1 of 0764 (the update that gives existing codes an expiry). CI does not check its effect on live codes. Concurrent calls (the lock, and the decision races) are not tested; the lock and the `for update` locks are reasoned, not exercised.
- Not tested: `dpdp_my_clients` for an active member. The test database has no obligation rows, so the list is empty for everyone. The test checks only that a pending member gets an empty list.

## Known gaps and disclosures

- **Owner-initiated paths that still create active members.** These paths predate this change and are owner-initiated, so they are outside the code-join path. They are not changed here.
  - `dpdp_assign_person` (`db/reference-migrations-from-compliance-tracker/0666_dpdp_page_job_controls.sql:226`, which calls `dpdp__find_or_create_membership`, insert at `0605_dpdp_wo011_step3_owner_rpc.sql:150`) creates an active staff row.
  - `dpdp_complete_owner_first_visit` (`0605:328` and `0605:350`) creates an active row.
  - `dpdp_confirm_ai_draft`, ASSIGN and ADD_PERSON (`0610_dpdp_wo013_ai_work_link.sql:1462`) creates an active staff row.
  - Self-signup `dpdp_create_my_org` makes the creator the active owner of a NEW organisation (`0655:182`, `0674:1487`). `dpdp_create_client_org` (0764 section 7) makes the firm user an active staff member of the client organisation it creates.
- **An owner can assign a job to a pending or revoked person.** `dpdp__find_or_create_membership` returns the existing row in any state (`db/reference-migrations-from-compliance-tracker/0605_dpdp_wo011_step3_owner_rpc.sql:144-148`). The person gets no access from that row, because access needs an active row.
- **Pending people visible in the AI link's people list.** `dpdp_ai_link_register`, section 'people' (`0720_dpdp_ai_link_hide_emails_default.sql:170-175`) has no state filter. With hide-emails off, a link holder who is an owner, coordinator, Grievance Officer or CA sees the e-mail of a pending person. This PR does not change it (the function body would be copied into 0764). Fix in a follow-up.
- **Expired owner invitations in the owner's list.** `dpdp_list_pending_members` still lists an expired owner invitation with a past `expiresAt` and no flag. The screen shows "Invited as owner. Waiting for them to accept (until <date>)" (`dpdp-app/src/components/JoinRequests.tsx:59-62`). The owner can withdraw it.
- **Owner invitations need no app screen.** `dpdp_invite_owner` has no button in the app in 0.3.0. An owner can call it through the database API. The refusal text in 0764 (`Ask an owner to send you an owner invitation to your e-mail address`) therefore depends on that call.
- **Refused code redemption by a removed owner.** A revoked owner row cannot be re-opened by a code (0764 section 3). An owner's invitation can re-open it (section 8c). This is an owner's decision, not a code.
- **Code sharing.** A live code is e-mailed to owners only, but anyone who holds it can join with several sign-ins. Each join is a pending request, and each pending request counts toward the 50-waiting cap. A person holding a live code can fill the 50 slots and block real requests until an owner clears them.
- **Owner paths that do not stop an active owner.** An owner can withdraw a pending invitation, but nothing in this PR removes an active owner.

## Not in this change

- The anonymous-callable functions (review item G5) are unchanged. They are out of scope for this PR.
- The public policy page (review item G2) is unchanged. It is out of scope for this PR.
- Single-use codes are not implemented. A code can be used by several people while it is live, and each use is a request that an owner decides.
- No app screen calls `dpdp_invite_owner`, and none shows the "expired" state of an owner invitation.
- Receipts and invoices are not changed. See "Receipts and invoices".
