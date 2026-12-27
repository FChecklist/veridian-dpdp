# DPDP go-live plan (for owner approval; nothing below has been run)

**Superseded (note of 27 Dec 2026).** Releases 0.5.0 and 0.6.0 went out on 25 Dec 2026 and deploys are now made from this repository; see `CHANGELOG.md`. The text below is the plan as written before that, kept for the record. Do not run its steps again.

Status 24 Dec 2026. Code is merged in this repository. No migration is applied, nothing is deployed, no e-mail has been sent.

## Before anything
- The live site deploys from `FChecklist/compliance-tracker`, where a push to `main` that changes `dpdp-app/**` can deploy by itself. Do not merge the port there until the database steps below are ready.
- No preview deploy was made: `dpdp-app/DEPLOY.md` sets the Preview environment to the live Supabase project, so a preview would use the live database.
- Not done yet: porting the migrations to compliance-tracker and testing them there (DPDP-021 to 024).
- Confirm in Supabase Auth that e-mail confirmation is required on every sign-up path (needed by 0764, see `invite-approval-deploy-order.md`).
- Confirm compliance-tracker writes consent tokens as hashes before 0765. 0765 clears plain tokens and cannot be undone without a backup.

## Steps, in order (each needs the owner's yes)
| # | Step (plan id) | Check after | Rollback |
|---|---|---|---|
| 1 | Read-only checks and a backup export (DPDP-088): migration ledger, cron jobs, function bodies against this repo, tables 0761-0763 present | Export opens; counts saved | none needed |
| 2 | Apply 0764 and 0768 (089) | queries in `invite-approval-deploy-order.md` | `down/0764`, `down/0768` |
| 3 | Apply 0765 alone (090) | a new consent link opens | restore from the backup. Do not run `down/0765`: it breaks consent links |
| 4 | Apply 0766 and 0769 (091) | designation column exists; new officer due date is 30 days | `down/0766`, `down/0769` |
| 5 | Apply 0770 to 0786 one at a time, in number order (092) | new read-only catalogue queries, written and reviewed first; never run `db/tests` on live (they write test data) | the matching file in `down/`, newest first |
| 6 | Deploy app and Edge Functions (093), with `CLIENT_PAGES_ENABLED` and `DPDP_DISCOVER_GROUPS` unset and the database publish switch off | version.json shows 0.5.0; sign-in works | Cloudflare "Rollback to this deployment"; redeploy the previous function version |
| 7 | Change 0767 first so the Monday digest is `35 3 * * 1` (09:05 IST, clear of the daily legal-clock job) and update its test; then apply it (094) | cron.job rows | `down/0767` |
| 8 | Walk-through with one test client (095). Owner invites are dry run only, so no e-mail arrives | each screen; one `dry_run` row | remove the test client |
| 9 | Starter-list back-fill for existing organisations (096). Blocked: only a dry run exists; a committing back-fill and its rollback must be written and audited first | dry-run counts | not yet written |
| 10 | Watch the first Monday run (097). The history e-mail is dry run and not scheduled | digest sends, answers, dashboards | disable the cron job |
| 11 | Version record in `app_versions` (098), registry and records merges (099), deployment ownership (100) | SELECT the row | delete the row |

## Owner questions (A is recommended)
| Question | A | B |
|---|---|---|
| Points 19 to 37 of the process file are missing (DPDP-001, 073 to 081) | Paste their text | Close the project on points 1 to 18 |
| New screen and e-mail wording (035, 045, 069) | Review the lists in PRs 66 to 71 before deploy | Change them first |
| Contact types and seven recipient groups (003, 004) | Keep what is built | Send the exact list |
| Reply time shown in the app (30 days) against the privacy notice (14 days) | Change the app to 14 days | Change the notice |
| Public client pages | Keep the switch off until per-client approval is built | Switch on with the owner approving each client by hand |
| Officer appointment mode default `office_order` | Ask the user to choose | Keep the default |
| Starter list has 7 items, plan says 12 (046) | Accept 7 | Send the other items |
| Legacy step 82 item (PR 41 and 42) | Keep ACCEPT, close PR 41 | Restore the test |
