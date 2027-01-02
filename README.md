# veridian-dpdp

## Central theme (29 Dec 2026)

DPDP: Auditable and transparent DPDP process to discover, decide and do what data is there with the clients/customers of the CA/CS firm, where it helps the CA/CS firm to establish one more practice and is the first step towards an audit of data as per DPDP, where the CA/CS firm pays a yearly subscription.

Veridian DPDP: the DPDP-compliance product (website app, payment and e-mail Edge Functions, inbound-mail worker, CI workflows). Public repository since 13 Dec 2026 (owner decision; a full-history scan found no real secrets).

**This is a COPY made on 3 Nov 2026 from FChecklist/compliance-tracker commit `7ff2f835d78e097314f5539ee1d554cac1b71b7b` (code only, no history). The live deploy still comes from compliance-tracker until the owner approves the switch-over.** Nothing in this repo deploys by itself: the deploy, smoke and site-health workflows are manual-only (`workflow_dispatch`) and marked DISABLED-IN-COPY.

## Live hosts today (do not change)
- Apex `veridian-aios.com` and `app.veridian-aios.com` on Cloudflare Pages project `veridian-dpdp-app` (D1 `dpdp-telemetry`).
- Edge Functions on the shared Supabase project; inbound mail via the Cloudflare Worker `dpdp-inbound-mail`.

## Layout
- `dpdp-app/` Vite + React app (own package.json, bun.lock, wrangler.toml, tests, scripts).
- `supabase/functions/dpdp-*` 10 Edge Functions: ai-link, audit, audit-lifecycle, inbound-mail, invoice-email, lifecycle-email, monday-email, partner-email, pay, track.
- `supabase/functions/_shared/` only the 23 files those functions import (mail, audit, visit, ai-link, terms). The rest of the old `_shared` stays in compliance-tracker.
- `workers/dpdp-inbound-mail/` Cloudflare Worker.
- `scripts/` DPDP scripts (`scripts/dpdp/`, `dpdp-inbox-placement.ts`, `verify/ai-link/simulate-dpdp-external-ai.mjs`).
- `.github/workflows/` dpdp-app-ci (runs on PR/push, no secrets), deploy / live-smoke / site-health (manual only).
- `db/reference-migrations-from-compliance-tracker/` read-only copies of DPDP migrations (see its README).
- `db/pending-migrations/` proposed DPDP migrations, NOT applied by anything in this repo; each has a down file in `down/`. Batch 1 (0.3.0): `0765` consent-link token stored as a hash, `0766` Grievance Officer designation, `0767` Monday digest at 09:00 IST (marked DO NOT APPLY). Numbers start at 0765 because PR 55 uses 0764. `0787` computes the 14-day reply date the Privacy Notice promises (90-day resolution dates unchanged).
- `docs/` DPDP product notes and the extraction plan.
- `docs/TESTING-HISTORY.md` testing history, 18 Oct to 17 Dec 2026.
- `docs/invite-approval-deploy-order.md` deploy and rollback order for migration 0764 (invite codes and owner approval).

## Claude connector

`dpdp-app/functions/mcp.ts`, `functions/oauth/`, `functions/.well-known/` (logic in `functions/_mcp/`) and the page `/app/connect/`.
Pages secret `MCP_TOKEN_KEY` (32+ characters) switches it on; unset, every connector address refuses. `MCP_WRITES_OFF=1` = read-only.
It uses the existing `DB` (D1) binding for one-time-use marks and counters, and calls the `dpdp-ai-link` function.

## Run and test locally
```
cd dpdp-app
bun install
bun run typecheck
bun test
bun run build        # needs VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (placeholders are fine for a local build)
```
On a low-RAM Windows laptop set `NODE_OPTIONS=--max-old-space-size=2048` and run one heavy command at a time.

## Secret and variable NAMES (values are never in this repo)
- GitHub secrets (deploy workflow): `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
- GitHub variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public values).
- Edge Function env (Supabase secrets): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `APP_ORIGIN`, `DPDP_EMAIL_FROM`, `DPDP_AUDIT_VENDOR_IP_RANGES`. The code also refers to these secret names (set in Supabase, in the database vault, or in Worker secrets): `DPDP_AUDIT_SEAL_KEY`, `DPDP_INBOUND_SECRET`, `DPDP_RESEND_WEBHOOK_SECRET`, `DPDP_VISIT_KEY`, `DPDP_VISIT_PROXY_KEY`, `PAY_SERVICE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `DPDP_TIMER_SECRET`.
- Other names the functions read (optional or per feature): `ANALYTICS`, `ANALYTICS_DAILY_WRITES`, `ANALYTICS_KEY`, `CLOUDFLARE_EMAIL_TOKEN`, `DPDP_ACTION_PATH`, `DPDP_AUDIT_ALLOWED_ORIGINS`, `DPDP_AUDIT_CODE_MAX_AGE_SECONDS`, `DPDP_AUDIT_EXPORTS_PER_HOUR`, `DPDP_AUTH_EMAIL_FROM`, `DPDP_DISCOVER_GROUPS`, `DPDP_EMAIL_ICP_ENABLED`, `DPDP_FUNCTION_URL`, `DPDP_LEGAL_RESPONSE_DAYS`, `DPDP_OPERATOR_EMAIL`, `DPDP_SALES_FORWARD_TO`, `DPDP_UNSUBSCRIBE_PATH`, `DPDP_VISIT_RATE_PER_MIN`, `MARKETING_FORWARD_TO`, `PAY_HOP_URL`, `PAY_SERVICE_URL`, `REPORT_KEY`, `SEND_EMAIL_HOOK_SECRET`.
- Worker (`workers/dpdp-inbound-mail`): vars `DPDP_INBOUND_URL`, `MAX_RAW_BYTES`, `POST_TIMEOUT_MS`; secrets `DPDP_INBOUND_SECRET`, `FALLBACK_FORWARD_TO`.
- Local scripts only: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `DPDP_ORIGIN`, `DPDP_FUNCTIONS`, `DPDP_PEERS`.

## What stays in compliance-tracker
The older Next.js DPDP side (`src/app/dpdp*`, `src/app/api/dpdp`, `src/lib/services/dpdp*`, `src/lib/dpdp*`), `drizzle/` ownership and numbering, the shared `src/lib/db/schema.ts`, `src/lib/db.ts`, tenant-scoped helpers, the `ai-os/` governance records.

## Next steps (owner / boss)
1. Set the secrets and variables above in this repo (owner enters values).
2. Run the workflows manually (`workflow_dispatch`), starting with live-smoke and site-health.
3. Deploy from this repo ONCE to the same Pages project and Supabase functions and compare with the live site (pages, payment order creation, e-mail path, inbound mail).
4. Only then disable the old repo's DPDP workflows and remove the moved paths there in one PR; enable the schedules here.


See [KNOWLEDGE-MAP.md](KNOWLEDGE-MAP.md) for what this repository is for and what the other repositories are for (updated 14 Nov 2026).

Version history is in [CHANGELOG.md](CHANGELOG.md) (current version 0.6.0, released 25 Dec 2026).
