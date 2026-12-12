# File path register: DPDP (P07)

Real paths on main (9d51a5e). Each path names its component (see COMPONENT_REGISTER.md). Not exhaustive for the 276 files under dpdp-app and supabase; the groups below cover the components.

| Path | Component |
|---|---|
| dpdp-app/index.html, dpdp-app/public/** | C01 |
| dpdp-app/src/lib/public-surface.mjs, dpdp-app/src/lib/mark139-mail.test.ts | C02 |
| supabase/functions/_shared/mark139.ts | C03 |
| supabase/functions/_shared/billing-mail.ts | C04 |
| dpdp-app/public/terms, privacy, refund, shipping, disclaimer, subprocessors, contact | C05 |
| dpdp-app/functions/api/status/health.ts | C06 |
| dpdp-app/public/version.json, dpdp-app/package.json | C07 |
| dpdp-app/public/pricing/index.html | C08 |
| db/console/0001_console_roles.sql | C12 |
| dpdp-app/src/lib/console-auth.ts, dpdp-app/src/lib/console-auth.test.ts | C10, C11 (on PR #12 branch, later) |
| dpdp-app/src/components/BillingPanel.tsx, PackNudge.tsx, OwnerPaymentAdmin.tsx | C22 |
| supabase/functions/dpdp-pay | C22 |
| supabase/functions/dpdp-invoice-email | C23 |
| supabase/functions/dpdp-inbound-mail, workers/dpdp-inbound-mail | C24 |
| supabase/functions/dpdp-audit, dpdp-audit-lifecycle, dpdp-lifecycle-email, dpdp-monday-email, dpdp-partner-email | mail and audit jobs (see COMPONENT_WIRING_MAP.md) |
| dpdp-app/scripts/scan-bundle.mjs, check-two-doors.mjs, generate-public-facts.mjs | release checks (CI) |
| .github/workflows/dpdp-app-ci.yml, dpdp-app-deploy.yml | CI and deploy (dispatch only) |
| dpdp-app/functions/api/console/_signin-wiring.ts, dpdp-app/functions/api/console/signin/request.ts, dpdp-app/functions/api/console/signin/use.ts | C25 |
| dpdp-app/src/lib/console-signin-service.ts, console-signin-route.ts, console-signin-store.ts, and their .test.ts files; dpdp-app/src/lib/console-signin-mount.test.ts | C10, C25 |
| dpdp-app/src/lib/module-guards.ts, dpdp-app/src/lib/module-guards.test.ts | C26 |
| docs/KNOWN_ISSUES.md | C10 |
