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
| C10 | Console sign-in rules (magic link, rate limit, lock) | 2 (rules) | IMPLEMENTED - NOT VERIFIED | dpdp-app/src/lib/console-auth.ts; console-auth.test.ts (PR #10 f88dc68, PR #12 pending) | 963 tests pass on 924c1d8; no server or UI yet |
| C11 | Console role checks (deny by default) | 2 | IMPLEMENTED - NOT VERIFIED | dpdp-app/src/lib/console-auth.ts (can()) | Tests cover prototype keys and unknowns |
| C12 | Console roles table | 4 (data) | BLOCKED | db/console/0001_console_roles.sql (NOT APPLIED) | Owner apply only (live DB write); DEC-P07-004 |
| C13 | Console shell and sign-in screens | 5 | NOT STARTED | (none yet) | Next UI build; see projects/P07/NEXT_ACTIONS.md |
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

Owner items: see projects/P07/BLOCKERS.md (in the registry repo). Linked rule drafts: projects/P07/business-rules/ (registry).
