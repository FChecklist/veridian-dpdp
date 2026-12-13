# P07 sign-in: retention, real-Postgres check, and the switch-on runbook

Project: P07 (DPDP). Version: unreleased (set at release by the coordinator). Change IDs: CHG-P07-20261213-SIGNINPRUNE, CHG-P07-20261213-SIGNINPGCHECK.
Date: 2026-12-13. Status: committed to the PR 44 branch with the one pass. Nothing is applied to any database and nothing is scheduled.

## 1. Retention (owner decision, in chat, 13 Dec 2026)

| Table | Holds | Age column | Kept for |
|---|---|---|---|
| console_signin_requests | one row per link request (rate limit) | at_ms | 1 day |
| console_signin_failures | one row per failed use (lock) | at_ms | 1 day |
| console_signin_links | single-use links, incl. plain e-mail addresses | issued_at_ms | 180 days |
| console_audit_events | audit lines (kind, hashed actor, time) | at_ms | 180 days |

Why 1 day for the rate-limit rows: their limits work in 15-minute windows, so a day of history is more than enough, and it bounds the row count when IP addresses rotate.

- SQL: `db/console/0003_console_signin_prune.sql` defines `public.dpdp_signin_prune()`. It is DRAFT and NOT APPLIED.
- TypeScript: `dpdp-app/src/lib/console-signin-prune.ts` (`pruneSigninTables`), the same rule, used by tests and manual runs. Not a schedule.
- Scheduling: the repo's existing scheduler for the DPDP jobs is **pg_cron** (the `dpdp-audit-lifecycle` and `dpdp-lifecycle-email` functions say so in their headers). The prune is called from pg_cron. No new infrastructure, and no edge function is deployed or changed.

### Owner steps (in order; none is done by the builder)
1. Back up the four sign-in tables (or confirm the backup policy covers them).
2. Apply `db/console/0003_console_signin_prune.sql` to verdian-ai (project ref pcrjmlpuqsbocqfwoxod) in the SQL editor, after your approval.
3. Check the job name is free: `select jobname from cron.job;`
4. Schedule it once (daily at 03:17 UTC):
   ```sql
   select cron.schedule('dpdp-signin-prune', '17 3 * * *', $$select public.dpdp_signin_prune()$$);
   ```
5. Verify: `select jobname, schedule, active from cron.job where jobname = 'dpdp-signin-prune';` and after the first run, `select status, return_message from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'dpdp-signin-prune') order by start_time desc limit 1;`
6. To stop it: `select cron.unschedule('dpdp-signin-prune');`

## 2. Real-Postgres check (owner runs it; never on the live project)
Script: `dpdp-app/scripts/signin-pg-check.ts`. It refuses any host other than localhost / 127.0.0.1 / ::1, creates a random private schema, applies `db/console/0001` and `0002` inside it, runs 30 parallel per-key claims (expects exactly 20), checks the BYPASSRLS-or-owner condition, runs the prune on an old row, then drops its schema.

Owner checklist:
1. Start a LOCAL throwaway Postgres on your own machine (for example a Docker container). Never use the Supabase project URL.
2. Install the postgres driver locally only if it is not yet in `package.json` (it is an owner-approved lockfile change; do not commit it from this check).
3. Set `DPDP_SIGNIN_TEST_DB_URL` to the local URL in the terminal only (never in a repo file).
4. From `dpdp-app`, run `bun run scripts/signin-pg-check.ts`.
5. Expect five PASS lines and "ALL CHECKS PASSED". Any FAIL or a host refusal stops the switch-on.
6. Record the output (without the URL) in `tests.csv` with the head SHA tested.
7. Delete the local database.

## 3. Switch-on runbook: the four switches and the preconditions
Nothing below is done by this change. Each step is a separate owner or coordinator decision.

**The four switches** (all must be set, in this order, for a live sign-in):
1. `CONSOLE_SIGNIN_ROUTE_ENABLED` in `dpdp-app/src/lib/console-signin-route.ts` (code, currently `false`). Turns on both routes.
2. `SIGNIN_MAIL_WORDING.approved` in `dpdp-app/src/lib/console-signin-wording.ts` (code, currently `false`). Set only with the owner-approved subject and body committed with it.
3. `DPDP_SIGNIN_WORDING_APPROVED` = `1` in the Pages dashboard (environment, currently unset). Both 2 and 3 are required.
4. The live wiring: `liveDeps` in `dpdp-app/functions/api/console/_signin-wiring.ts` (code, currently returns `null`, so the routes answer 503). See N9 below.

**Preconditions (each must be done and recorded before switch-on):**
- **P-DRIVER (N6): the Postgres driver is not in `package.json`.** The live code takes an injected driver. Owner decision: how Pages Functions reach Postgres. Options: (a) a Cloudflare Hyperdrive binding to the verdian-ai Postgres (recommended: pooling and no raw socket in our code); (b) the `postgres` package over a direct connection, needing `nodejs_compat` and an owner-approved lockfile change. Until decided, the live wiring stays `null`.
- **P-RESEND (N9): Resend click tracking.** The link is in the mail body. If click tracking rewrites links, the token passes through Resend's tracker. Owner or coordinator confirms, in the Resend dashboard for the sender domain, that open and click tracking are OFF for that domain, and records the screenshot or setting in the registry. Not verified from code.
- **P-PG: the real-Postgres check (section 2) passes** on the head that will be switched on.
- **P-RETENTION: the prune (section 1) is applied and scheduled** by the owner.
- **P-CONSUMER: the sign-in page is mounted** to read `#token=` and call `consumeFromFragment` (`dpdp-app/src/lib/console-signin-consume.ts`). The module exists and is tested; the mount into the page is a later change, behind the route switch.
- **P-HEADERS: the `/console/*` headers are deployed** (Referrer-Policy no-referrer, no-store, noindex), verified on the live site after the next Pages deploy by the coordinator.
- **P-SESSION (owner decision):** a valid link is consumed on use and currently shows "not switched on yet". Session creation is not built; deciding its design is a precondition for any real sign-in.

## 4. Not done here
- `DPDP_SIGNIN_WORDING_APPROVED` stays unset; the wording is not approved.
- No live database write, no deploy, no flag change, no mail, no schedule created.
