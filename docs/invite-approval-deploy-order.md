# Invite codes and owner approval: deploy order (P07 DPDP, app 0.3.0)

Status: not released. The change is in a pull request. It is not merged, not deployed, and not applied to any database.

## What the change does

- A join with an invite code creates a pending request. The person has no access until an owner approves it.
- New invite codes expire 7 days after they are issued. Codes that exist when 0764 is applied get an expiry 7 days after that moment. A code already e-mailed (for example in a Monday digest) stops working then. The Monday timer issues a new code once the old one has expired.
- Only an owner can see or issue the invite code (`dpdp_my_org_invite_link`). An owner can revoke it.
- An owner e-mail given when a firm creates a client is a pending owner. The invitation expires 14 days after it was sent. The invitee accepts it after signing in. The owner who sent it can withdraw it. This change sends no e-mail to the invitee.
- At most 50 requests and invitations can wait in one organisation. A join beyond that is refused.
- A revoked owner cannot re-join with an invite code.
- Invoice and receipt e-mails go to an active owner only.
- No per-IP or per-account rate limit is added to code redemption. The limit is the 50-request cap per organisation.

The database part is `db/pending-migrations/0764_dpdp_invite_pending_approval.sql`. Its rollback is `db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`.

## Where migration 0764 belongs

Migrations live in the one global sequence in `FChecklist/compliance-tracker`, folder `drizzle/`. The next free number is 0764: the highest file there is `0763_dpdp_icp_monday_block.sql` (checked with the GitHub API on 20 Dec 2026). The owner decides whether the file is copied into `drizzle/` as `0764_dpdp_invite_pending_approval.sql` when the PR is approved. The copy in this repository is a reference only.

## Which workflow deploys the app

- In this repository (`veridian-dpdp`), `.github/workflows/dpdp-app-deploy.yml` runs only when started by hand (`workflow_dispatch`).
- In `FChecklist/compliance-tracker`, the copy of `dpdp-app-deploy.yml` runs on every push to `main` that changes `dpdp-app/**` (checked with the GitHub API on 20 Dec 2026). Merging this PR into this repository deploys nothing. Merging the same change into compliance-tracker would deploy the app there.

## Order of steps (owner only)

1. Review and approve this PR. Do not merge it until migration 0764 is applied or the owner accepts the gap described below.
2. Take the rollback point: note the current app version (0.2.10) and the Cloudflare deployment that serves it.
3. Read-only pre-check on the live project, before applying anything. In the SQL editor, run `pg_get_functiondef` for the five existing functions that 0764 replaces (`dpdp_my_org_invite_link`, `dpdp_join_org_via_invite`, `dpdp_timer_ensure_link_codes`, `dpdp__create_client_org_core`, `dpdp_timer_invoice_details`) and compare the bodies with the reference copies in `db/reference-migrations-from-compliance-tracker/` (0657, 0609, 0660). Then check:
   - `dpdp.org_invite` has no `expires_at` column yet;
   - the values allowed for `dpdp.membership.state` include `pending` (type `dpdp.membership_state`);
   - `dpdp.identity_email` exists;
   - none of the seven new names exists yet (`dpdp_list_pending_members`, `dpdp_approve_member`, `dpdp_decline_member`, `dpdp_revoke_org_invite`, `dpdp_my_pending_owner_invites`, `dpdp_accept_owner_invite`, `dpdp_withdraw_owner_invite`).
   If a body differs from the reference copy, stop and ask for a new review. Live tables made with `db:push` (migration 0721 notes) have no migration file, so drift is possible.
4. Apply 0764 to the live project. Run the up file once. Then check with a read-only query that the functions exist and that `dpdp.org_invite.expires_at` has no NULL rows.
5. Owner review of people already admitted. Before the deploy, run this read-only query and decide each row. This PR does not remove them. People admitted through the open code before this change keep active access.

   ```sql
   select m.org_id, i.primary_email, m.level, m.created_at
   from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id
   where m.state = 'active' and m.level = 'staff' and m.joined_via = 'invited'
   order by m.org_id, m.created_at;
   ```

6. Deploy app 0.3.0 (through the compliance-tracker workflow above, or by hand).
7. Check the live site: `/version.json` shows 0.3.0. A test owner sees "People waiting to join". A staff member does not see the invite link.

### Why the order matters

- Merging before 0764 is applied is safe but inactive. The new calls fail, and the app falls back to the old screens. The old join still makes an ACTIVE member until 0764 is applied.
- Applying 0764 before app 0.3.0 is live leaves a gap. Requests wait as pending, but the 0.2.10 app has no approve screen and the invitee has no accept screen until 0.3.0 is deployed. Nothing is granted in that window.

## Rollback

1. Roll the app back to 0.2.10.
2. Clear the waiting list: an owner approves or turns down each pending staff request, and withdraws each pending owner invitation ("Withdraw invitation" in the app).
3. Run `db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`. Step 0 stops while any pending row exists. It then deletes the expired and revoked invite codes. A live code is kept, and after the rollback it never expires.
4. Run `db/tests/0764_rollback_checks.sql`. It checks that the seven new functions and the `expires_at` column are gone, that a deleted code no longer joins, and that a live code joins as an active member.

Rolling back reopens the G1 exposure: anyone holding a live code joins as an active member again. Do it only if the app change must be undone and the owner accepts that.

## Tests

- `db/tests/run-chain.sh` (lean) builds an empty Postgres database from the reference migrations, applies 0764 and runs `db/tests/0764_invite_pending_approval.test.sql`.
- `run-chain.sh full` also runs the rollback fixture, the rollback, the rollback checks, and a second apply of 0764 (applied twice).
- The reference chain is replayed with function-body validation switched off (`run-chain.sh`, the `replay_reference` function). The reference copies are not strictly replayable in filename order. 0764 itself is applied with validation on.
- The test database is stock Postgres 16. The `pg_net` and `pg_cron` lines are skipped, and `db/tests/bootstrap.sql` stands in for them. So the timer schedule is not run.
- The app tests (`dpdp-app/src/lib/mock-client.test.ts`) run in `.github/workflows/dpdp-app-ci.yml`. The mock client does not model owner invitations, so the owner-row screen is not covered by the mock end-to-end tests.
- Not tested: the legacy backfill in section 1 of 0764 (the update that gives existing codes an expiry). CI does not check its effect on live codes.

## Known: owner-initiated paths that still create active members

These paths predate this change and are owner-initiated, so they are outside G1. They are not changed here.

- `dpdp_assign_person` (`db/reference-migrations-from-compliance-tracker/0666_dpdp_page_job_controls.sql:226`, which calls `dpdp__find_or_create_membership` at 0605:150) creates an active staff row.
- `dpdp_complete_owner_first_visit` (0605:328 and 0605:350) creates an active row.
- `dpdp_confirm_ai_draft`, ASSIGN and ADD_PERSON (0610, owner check at 0610:1443, insert at 0610:1462) creates an active staff row.

## Not in this change

- The anonymous-callable functions (review item G5) are unchanged.
- The public policy page (review item G2) is unchanged.
- Single-use codes are not implemented. A code can be used by several people while it is live, and each use is a request that an owner decides.
