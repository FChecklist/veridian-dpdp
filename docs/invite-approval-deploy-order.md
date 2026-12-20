# Invite codes and owner approval: deploy order (P07 DPDP, app 0.3.0)

Status: the change is in a pull request. Nothing here is applied to any database.

## What the change does

- A join with an invite code creates a pending request. The person has no access until an owner approves it.
- Invite codes expire after 7 days. An owner can revoke the current code.
- An owner e-mail given when a firm creates a client is a pending owner. That person gets access after signing in and accepting.

The database part is `db/pending-migrations/0764_dpdp_invite_pending_approval.sql`. Its rollback is `db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`.

## Where migration 0764 belongs

Migrations live in the one global sequence in `FChecklist/compliance-tracker`, folder `drizzle/`. The next free number is 0764: the highest file there is `0763_dpdp_icp_monday_block.sql` (checked with the GitHub API on 20 Dec 2026). The owner decides whether the file is copied into `drizzle/` as `0764_dpdp_invite_pending_approval.sql` when the PR is approved. The copy in this repository is a reference only.

## Order of steps (owner only)

1. Review and approve this PR. Do not merge it until the steps below are planned.
2. Take the rollback point: note the current app version (0.2.10) and the Cloudflare deployment that serves it.
3. Apply 0764 to the live project. Run the up file once, then check with a read-only query that the functions exist and that `dpdp.membership` has no unexpected `pending` rows.
4. Deploy app 0.3.0.
5. Check the live site: `/version.json` shows 0.3.0, and a test account can see the "People waiting to join" section only as an owner.

Why the order matters: until 0764 is applied, the old `dpdp_join_org_via_invite` still makes an ACTIVE member. The app change alone does not close the gap. The app 0.3.0 calls the new functions, and on a database without them those calls fail. The app then shows the old screens.

## Rollback

1. Roll the app back to 0.2.10.
2. Have the owner decide every request still waiting (approve or turn down).
3. Run `db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql`. The file first checks that no `pending` membership row exists, and stops if one does.
4. Run `db/tests/0764_rollback_checks.sql`. It checks that the new functions and the `expires_at` column are gone.

Rolling back the migration reopens the invite-code gap. Do it only if the app change has to be undone and the owner accepts that.

## Tests

- `db/tests/run-chain.sh` builds an empty Postgres database from the reference migrations, then applies 0764 and runs `db/tests/0764_invite_pending_approval.test.sql`.
- Workflow `.github/workflows/dpdp-db-invite-tests.yml` runs it on pull requests that touch `db/`. Run it by hand with `full` set to true to add the rollback round trip and a second apply of 0764.
- The app tests (`dpdp-app/src/lib/mock-client.test.ts`) run in `.github/workflows/dpdp-app-ci.yml`.

## Not in this change

- The nine anonymous token functions (review item G5) are unchanged.
- The public policy page (review item G2) is unchanged.
- Single-use codes are not implemented. A code can be used by several people within its 7 days, and each use is a request that an owner decides.
