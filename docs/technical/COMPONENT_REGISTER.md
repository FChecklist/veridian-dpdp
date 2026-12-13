# Component register: DPDP (P07), version 0.2.7

**Standard:** governance/UNIVERSAL_SOFTWARE_BLUEPRINT.md (templates/COMPONENT_REGISTER_TEMPLATE.md). Status key: NOT STARTED, IN PROGRESS, IMPLEMENTED - NOT VERIFIED, VERIFIED COMPLETE, BLOCKED, FAILED, NOT APPLICABLE. Paths are real. Business rules and the console plan are linked, not copied.
**Date of last check:** 12 Dec 2026. Live version checked: 0.2.7 (main 9d51a5e plus PR 10 f88dc68, which is not reachable from the site).

| ID | Component | Layer | Status | Paths (real) | Evidence / gap |
|---|---|---|---|---|---|
| C01 | Public static site shell and pages | 5 (UI) | VERIFIED COMPLETE | dpdp-app/index.html, dpdp-app/public/*, dpdp-app/*/index.html | Live 200 on /, /terms/, /privacy/, /sitemap.xml (12 Dec) |
| C02 | Page 139 mark | 5 | VERIFIED COMPLETE | dpdp-app/src/lib/public-surface.mjs; dpdp-app/src/lib/mark139-mail.test.ts | Live home carries class "mark139 notranslate" (12 Dec); test every page |
| C03 | Outbound mail 139 mark | 3 | IMPLEMENTED - NOT VERIFIED | supabase/functions/_shared/mark139.ts | Tests pass in CI; no live mail walked |
| C04 | Money text rules (rupee sign) | 3 | IMPLEMENTED - NOT VERIFIED | supabase/functions/_shared/billing-mail.ts; dpdp-app/src/lib/release-0-2-3.test.ts | Tests pass; live mail not walked |
| C05 | Legal pages (terms, privacy, refund, shipping, disclaimer, subprocessors, contact) | 5 | IMPLEMENTED - NOT VERIFIED | dpdp-app/public/terms, privacy, refund, shipping, disclaimer, subprocessors, contact | Owner legal text pending (DEC-P07-001) |
| C06 | Health route | 6 | VERIFIED COMPLETE | dpdp-app/functions/api/status/health.ts | Live /api/status/health ok, 0.2.7 (12 Dec) |
| C07 | Version pin and footer line | 6 | VERIFIED COMPLETE | dpdp-app/public/version.json; dpdp-app/package.json | Live 0.2.7 (12 Dec) |
| C08 | Pricing page wording | 5 | IMPLEMENTED - NOT VERIFIED | dpdp-app/public/pricing/index.html (PR #11, 9c3ce0e) | Audits A and B PASS; release gate pending |
| C09 | Sign-in mail route (magic link sender) | 3 | BLOCKED | Source lives in FChecklist/compliance-tracker: supabase/functions/dpdp-auth-send-email (not in this repo) | Only the CI fixture copy exists here; owner to confirm source home |
| C10 | Console sign-in rules and server logic (magic link, rate limit, lock, single use) | 2 and 3 | BUILT, NOT CONNECTED | dpdp-app/src/lib/console-auth.ts; dpdp-app/src/lib/console-signin-service.ts (+ .test.ts) | Rules merged f88dc68 and a1a04e9; server logic merged 7b2da24 (head 544f025, CI success, Audit A PASS minors, Audit B PASS). Guards (per-IP, global, recipient authorisation) in dpdp-app/src/lib/console-guards.ts, PR #16 (proposed values, not wired). Not reachable; BUILT, NOT CONNECTED: the store, the route and the live module (dpdp-app/src/lib/console-signin-live.ts) are built. liveDeps returns null, so the routes answer 503. The module is not connected. Mount (PR #25, merged): Pages Functions dpdp-app/functions/api/console/signin/request.ts and use.ts, helper _signin-wiring.ts. Flag OFF: 404. Live module: built, but liveDeps returns null (not connected). Modules and env names: docs/technical/SIGNIN_RETENTION_AND_PG_CHECK.md section 3b (DPDP_SIGNIN_DB_URL, DPDP_SIGNIN_HASH_SECRET, DPDP_SIGNIN_MAIL_KEY, DPDP_SIGNIN_MAIL_FROM, DPDP_SIGNIN_LINK_BASE). Database: 0001 and 0002 APPLIED (DEC-P07-011); 0003 NOT applied. |
| C11 | Console role checks (deny by default) | 2 | IMPLEMENTED - NOT VERIFIED | dpdp-app/src/lib/console-auth.ts (can()) | Tests cover prototype keys and unknowns |
| C12 | Console roles table (and the four sign-in tables, db/console/0002) | 4 (data) | APPLIED | db/console/0001_console_roles.sql, db/console/0002_console_signin_tables.sql. Applied to verdian-ai on 13 Dec 2026 (DEC-P07-011) by the coordinator, on the owner's instruction, after a zero-table pre-check; five tables with RLS verified. db/console/0003 (prune) is NOT applied. | DEC-P07-004; DEC-P07-011 |
| C13 | Console shell and sign-in screens | 5 | IN PROGRESS | dpdp-app/src/lib/console-signin-view.ts (+ .test.ts), PR #17 | View-model of screen states only (tests first). No browser UI, no route. Next: wire and approve |
| C14 | Notice module | 5 | NOT STARTED | (none yet) | Console plan steps 13-17 |
| C15 | Consent module | 5 | NOT STARTED | (none yet) | Console plan steps 18-22 |
| C16 | Data requests module | 5 | NOT STARTED | (none yet) | Console plan steps 23-26 |
| C17 | Grievance module | 5 | NOT STARTED | (none yet) | Console plan steps 27-30 |
| C18 | Breach register module | 5 | NOT STARTED | (none yet) | Console plan steps 31-34 |
| C19 | Children's consent module | 5 | NOT STARTED | (none yet) | Console plan steps 35-38 |
| C20 | Retention and erasure | 5 | NOT STARTED | (none yet) | Step 68; owner sets retention (step 67) |
| C21 | Audit evidence module | 5 | NOT STARTED | (none yet) | Console plan steps 43-46 |
| C22 | Money flow (credits, order, payment verify, ledger) | 3 | IMPLEMENTED - NOT VERIFIED | dpdp-app/src/components/BillingPanel.tsx; supabase/functions/dpdp-pay | Payments off; real payment test is owner-only |
| C23 | Invoice mail | 3 | IMPLEMENTED - NOT VERIFIED | supabase/functions/dpdp-invoice-email | Needs a verified payment to test |
| C24 | Inbound mail and worker | 3 | IMPLEMENTED - NOT VERIFIED | supabase/functions/dpdp-inbound-mail; workers/dpdp-inbound-mail | Fallback address is an owner decision (DEC-P07-001 scope; D21) |
| C25 | Console sign-in mount (Pages Functions) | 5 | IMPLEMENTED - NOT VERIFIED | dpdp-app/functions/api/console/_signin-wiring.ts; dpdp-app/functions/api/console/signin/request.ts, use.ts | Flag OFF, routes answer 404. liveDeps returns null, so an enabled flag fails closed (503). Not live. Deploy plan: projects/P07/SIGNIN-DEPLOY-PLAN.md (registry) |
| C26 | Consent and data-request guards (pure) | 5 | IMPLEMENTED - NOT VERIFIED | dpdp-app/src/lib/module-guards.ts (+ .test.ts) | Pure rules only: no UI, no route, no DB, no legal text. Purposes, deadlines and request wording are owner decisions. Steps 20-22, 25-26 stay open until the screens and walk exist |

Owner items: see projects/P07/BLOCKERS.md (in the registry repo). Linked rule drafts: projects/P07/business-rules/ (registry).
