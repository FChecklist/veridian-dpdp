# P07 sign-in: database state, retention, real-Postgres check, and the switch-on runbook

Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
Change IDs: CHG-P07-20261213-SIGNINPRUNE, CHG-P07-20261213-SIGNINPGCHECK. Date: 2026-12-13.
Decision references: DEC-P07-011 (migrations 0001 and 0002 applied), DEC-P07-004 (row level security line accepted).

## 0. Database state (exact)
| Migration | State | Record |
|---|---|---|
| db/console/0001_console_roles.sql | APPLIED to verdian-ai (project ref pcrjmlpuqsbocqfwoxod) on 13 Dec 2026 | DEC-P07-011 |
| db/console/0002_console_signin_tables.sql | APPLIED to verdian-ai on 13 Dec 2026 | DEC-P07-011 |
| db/console/0003_console_signin_prune.sql | NOT APPLIED. NOT scheduled. | owner step, section 1 |

Applied by the coordinator on the owner's instruction, after a zero-table pre-check. Five tables with row level security were verified: dpdp_console_roles, console_signin_links, console_signin_requests, console_signin_failures, console_audit_events.

## 1. Retention (owner decisions and the engineering rule)

| Table | Holds | Age column | Kept for | Basis |
|---|---|---|---|---|
| console_signin_requests | one row per link request (rate limit), keyed by the PLAIN e-mail address in address_key (rateLimitKey: lower-cased, plus-tag removed). It also holds the hashed IP-address keys (req-ip, use-ip) and the service-wide ceiling rows (send:all, use:all, unreg:all, audit:refusals). | at_ms | 1 day | engineering rule: the rate-limit window is 15 minutes. The store deletes a key's request rows older than the window on every claim (console-signin-store.ts claimKeySlot): that covers the hashed IP keys and the service rows (send:all, use:all, unreg:all, audit:refusals). The address-keyed link requests (claimRequestSlot) have NO in-path delete; they are removed only by the 1-day prune, which is not applied yet. |
| console_signin_failures | one row per failed use (lock) | at_ms | 1 day | engineering rule: a failure older than 1 day can change a decision only if failures have had no gap longer than 15 minutes from before the 1-day boundary up to the decision time (KNOWN_ISSUES item 3). Holds the PLAIN e-mail address in address_key (rateLimitKey). |
| console_signin_links | single-use links, incl. plain e-mail addresses | issued_at_ms | 180 days | owner decision in chat, 13 Dec 2026 |
| console_audit_events | audit lines (kind, hashed actor, time) | at_ms | 180 days | owner decision in chat, 13 Dec 2026 |

Why 1 day: a gap of more than 15 minutes between two consecutive failure rows cuts the chain (a window keeps only failures within 15 minutes, and a lock ends 15 minutes after its trip). Rows older than 1 day can therefore matter only inside an unbroken flood that spans the 1-day boundary and runs up to the decision time. That is the known limit, KNOWN_ISSUES item 3, and it applies to any finite retention period, not only to 1 day.

Code: `dpdp-app/src/lib/console-signin-prune.ts` (`pruneSigninTables`, same rule, used by tests and manual runs). SQL: `db/console/0003_console_signin_prune.sql` (`public.dpdp_signin_prune()`).

### Owner steps (in order; the builder does none of them)
1. Confirm the backup policy covers the four sign-in tables.
2. Confirm the pg_cron extension is enabled on verdian-ai: `select extname from pg_extension where extname = 'pg_cron';` (the code search did not find the scheduler, so this is the owner's check).
3. Confirm the job name is free: `select jobname from cron.job;` (the name used below must not appear).
4. Apply `db/console/0003_console_signin_prune.sql` to verdian-ai, after your approval.
5. Schedule it once (daily at 03:17 UTC):
   ```sql
   select cron.schedule('dpdp-signin-prune', '17 3 * * *', $$select public.dpdp_signin_prune()$$);
   ```
6. Verify: `select jobname, schedule, active from cron.job where jobname = 'dpdp-signin-prune';` and after the first run: `select status, return_message from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'dpdp-signin-prune') order by start_time desc limit 1;`
   **Row-count gate (N-b):** 0003 is `security invoker` with row level security on. A role that is neither the table owner nor BYPASSRLS would delete ZERO rows and report no error (RLS is enabled but not forced, with no policies). Before scheduling, confirm `select rolbypassrls from pg_roles where rolname = current_user;` returns `true` for the role the job runs as. After the first run, confirm old rows are gone: `select count(*) from console_signin_requests where at_ms < extract(epoch from now() - interval '1 day') * 1000;` must return 0 (use the same check for the other tables with their own age column).
7. To stop it: `select cron.unschedule('dpdp-signin-prune');`

## 2. Real-Postgres check (owner runs it; never on a hosted project)
Script: `dpdp-app/scripts/signin-pg-check.ts`. It refuses any URL that is not on the allow-list (localhost, 127.0.0.1 or [::1] only, no query, no second @), and it checks that the server answers on loopback before any DDL. It REFUSES if the sign-in tables, the function public.dpdp_signin_prune() already exists in public (the check looks at pg_tables and pg_proc: the five sign-in tables and the function). It then creates, in public, the tables (0001 and 0002) and the prune function (0003, unchanged, with its revoke lines; the anon and authenticated roles are created only if missing). At the end it drops exactly what it created, and the database is left as it was found. It creates no private schema: the prune pins its search_path to public, so the check must run in public to catch an unpinned path.
1. 30 parallel claims on one key, limit 20: exactly 20 succeed.
2. The connecting role has BYPASSRLS (the code's rule; table ownership is not accepted).
3. The 1-day window, through the SQL function `public.dpdp_signin_prune()` (the same statement pg_cron will run): request and failure rows 2 days old are deleted; rows 1 hour old are kept.
4. The 180-day window, through the same SQL function: link and audit rows 200 days old are deleted; rows 100 days old are kept. The check applies 0003 to the throwaway database only (the check creates the anon and authenticated roles if they are missing, and runs the revoke lines unchanged).

Expected output: **four PASS lines** and then `ALL CHECKS PASSED`. Any FAIL, or a refusal, stops the switch-on. Method: a native local Postgres on the machine (a local install on 127.0.0.1 or ::1). The loopback check fails closed behind a Docker bridge, by design; do not relax it for Docker.

**Status: NOT RUN.** No local database has been used for this check yet. The owner runs it on a local throwaway Postgres, and it must pass before 0003 is applied to verdian-ai (precondition P-PG). Until then the prune SQL is tested only by reading it.

Owner checklist:
1. Start a LOCAL throwaway Postgres on your own machine (for example a Docker container). Never use the Supabase project URL.
2. Install the postgres driver locally only if it is not yet in `package.json` (an owner-approved lockfile change; do not commit it from this check).
3. Set `DPDP_SIGNIN_TEST_DB_URL` to the local URL in the terminal only (never in a repo file). The URL must have NO query parameters (no `?host=` or any other); the script refuses anything else, and it checks that the server answers on loopback before any DDL.
4. From `dpdp-app`, run `bun run scripts/signin-pg-check.ts`.
5. Record the four PASS lines (without the URL) in `tests.csv` with the head SHA tested.
6. Delete the local database.

## 3. Switch-on runbook

**The four switches** (all required, in this order, for a live sign-in; none is set by this change):
1. `CONSOLE_SIGNIN_ROUTE_ENABLED` in `dpdp-app/src/lib/console-signin-route.ts` (code, currently `false`).
2. `SIGNIN_MAIL_WORDING.approved` in `dpdp-app/src/lib/console-signin-wording.ts` (code, currently `false`). Set only together with the owner-approved subject and body.
3. `DPDP_SIGNIN_WORDING_APPROVED` = `1` in the Pages dashboard (environment, currently unset; the owner has NOT approved the wording).
4. The live wiring: `liveDeps` in `dpdp-app/functions/api/console/_signin-wiring.ts` (code, currently returns `null`, so the routes answer 503).

**Preconditions (each done and recorded before switch-on):**
- **P-DRIVER:** the Postgres driver is not in `package.json`. Owner decision on how Pages Functions reach Postgres: (a) a Cloudflare Hyperdrive binding to verdian-ai (recommended), or (b) the `postgres` package over a direct connection, which needs `nodejs_compat` and an owner-approved lockfile change.
- **P-RESEND:** Resend click tracking. The link is in the mail body; if click tracking rewrites links, the token passes through Resend's tracker. Owner or coordinator confirms in the Resend dashboard, for the sender domain, that open and click tracking are OFF, and records the setting. Not verified from code.
- **P-PG:** section 2 passes (four PASS lines) on the head that will be switched on.
- **P-RETENTION:** section 1 must be done first: pg_cron confirmed, 0003 applied, and the job scheduled. As of this head: 0003 is NOT applied and NOT scheduled, and nothing prunes yet.
- **P-CONSUMER:** the sign-in page is mounted to read `#token=` and call `consumeFromFragment` (`dpdp-app/src/lib/console-signin-consume.ts`). Written and tested; the mount is a later change, behind the route switch.
- **P-HEADERS:** the `/console/*` headers (Referrer-Policy no-referrer, no-store, noindex) go live on the next Pages deploy regardless of the route switch. The `/console/` prefix is also NOT yet in PRIVATE_PAGES or robots.txt (open item, P-PINS and KNOWN_ISSUES item 12). This is benign (they only restrict); the coordinator verifies them on the live site after that deploy.
- **P-PINS (open item, KNOWN_ISSUES item 12):** `/console/` is added to the private-page list in `dpdp-app/src/lib/public-surface.mjs` and to `public/robots.txt` in a separate change that also updates the seven-prefix pin, the pwa, sw, rum and visit checks, and VP-9. Must be done before the sign-in flag is turned on.
- **P-USECEIL (KNOWN_ISSUES 13):** owner decision on the global use ceiling (use:all, 5000 per 15 minutes) before the flag goes on: accept, lower, or move the check.
- **P-AUDITCAP (KNOWN_ISSUES 14):** owner decision on the refusal audit cap (500 per day) before the flag goes on: a higher cap, a cap per kind, or accept.
- **P-RATE (owner step, both endpoints):** the edge (Cloudflare) rate-limit rule must cover `/api/console/signin/request` and `/api/console/signin/use`, per client address, before switch-on. In code, each request writes one rate-limit row per network address and use requests and refusal audit rows have service-wide daily or 15-minute ceilings (500 refusal audit rows per day; 5000 use requests per 15 minutes). The per-address write has no global cap in code; the edge rule is the bound, or the owner accepts it.
- **P-SESSION (owner decision):** a valid link is consumed on use and shows "not switched on yet". Session creation is not built.
- **P-SW7 (load test):** a load test on the chosen driver, before switch-on. The rate limits use global advisory locks, so concurrent requests serialise; the test must show the p95 latency of the request route under the expected peak, with the lock held. Not run.
- **P-SW6 (fragment and mail-security rewriters):** the token sits in the link fragment. Mail-security link rewriters or scanners that fetch links may log the full URL, including the fragment, and a browser extension or proxy may read it. Owner accepts this risk or changes the link (for example a one-time code page), recorded before switch-on. The page will clear the fragment with `history.replaceState` (console-signin-consume.ts), never `location.hash`.
- **SW-4 (owner acceptance):** Anyone who knows one registered address can use up its 5 sign-in requests per 15 minutes, so that person may get no mail for up to 15 minutes. A few known addresses could fill the service-wide ceiling of 300 sends per 15 minutes (about 28,800 mails a day) and delay sign-in mail for everyone. The Resend plan quota is NOT verified. Options: accept, or add an edge rate limit. Owner decision required before switch-on.
- **SW-9 (product decision):** A valid sign-in link is consumed on use, but no session is created in this release, and the page says console sign-in is not switched on yet. Before any real sign-in: decide how the session is created and for how long it lasts. Owner decision required before switch-on.

## 3b. Modules and environment names (names only; no values in the repo)

**Modules (sign-in, P07):** `console-signin-route.ts` (the one switch), `console-signin-route-core.ts` (request and use rules), `console-signin-service.ts` (link service), `console-signin-store.ts` (database store adapter), `console-signin-live.ts` (live dependencies, fails closed), `console-signin-pg.ts` (driver adapter), `console-signin-crypto.ts` (keyed hash and tokens), `console-signin-mail.ts` and `console-signin-mail-core.ts` (mail sender), `console-signin-wording.ts` (code wording, not approved), `console-signin-prune.ts` (retention), `console-signin-consume.ts` (fragment consumer, not mounted), `console-signin-request-guard.ts` (JSON-only guard), `dpdp-app/scripts/signin-pg-check.ts` and `signin-pg-guard.ts` (local check).

**Environment names (set in the Pages dashboard only; never in a repo file):**
- `DPDP_SIGNIN_DB_URL`: the database connection string (secret).
- `DPDP_SIGNIN_HASH_SECRET`: the keyed-hash secret, at least 16 characters (secret).
- `DPDP_SIGNIN_MAIL_KEY`: the mail provider key (secret).
- `DPDP_SIGNIN_MAIL_FROM`: the verified sender address.
- `DPDP_SIGNIN_LINK_BASE`: the https origin the link is built from.
- `DPDP_SIGNIN_WORDING_APPROVED`: must be `1` only after the owner approves the wording (also needs `SIGNIN_MAIL_WORDING.approved` in code).
## 4. Owner-accepted trade-off (recorded, not changed)
Knowing a registered address lets anyone use that address's 5 sign-in slots per 15 minutes, so the owner's own sign-in can be delayed. This is an availability trade-off the owner accepted: the neutral answer keeps the address private, and the slots reset within 15 minutes. Nothing in the code changes for it.

## 5. Not done here
- `DPDP_SIGNIN_WORDING_APPROVED` stays unset; the wording is not approved.
- No live database write, no deploy, no flag change, no mail, no schedule created.
