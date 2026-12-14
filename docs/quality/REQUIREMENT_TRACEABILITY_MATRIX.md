# Requirement traceability matrix: DPDP (P07)

Requirements come from the checklist (checklists/CL-DPDP.csv in the registry) and from the decisions. Evidence is a test file or a CI or live check, linked not copied.

| Req | Requirement | Component | Evidence | Status |
|---|---|---|---|---|
| CL-DPDP-08 | 139 mark on every page and in every e-mail | C02, C03 | dpdp-app/src/lib/mark139-mail.test.ts; live home 12 Dec | VERIFIED for pages; mail NOT VERIFIED live |
| CL-DPDP-05 | India only; the owner's personal address does not appear on public pages; any visitor may enter any email address (owner ruling X8) | C05 | dpdp-app/src/lib/release-0-2-2.test.ts | Tested; Gmail kept as backup (owner decision) |
| CL-DPDP-07 | Rupee sign in money mail, no "Rs" | C04 | dpdp-app/src/lib/release-0-2-3.test.ts | Tested; live mail not walked |
| CL-DPDP-04 | No consent tick box; no 10-year claim | C05 | release-0-2-2.test.ts (VP-4, VP-6) | Tested |
| CL-DPDP-06 | Health route and monitors green | C06 | live /api/status/health 12 Dec | VERIFIED |
| CL-DPDP-01 | Live version matches release | C07 | live /version.json 0.2.7 (12 Dec) | VERIFIED |
| CL-DPDP-03 | No "Test a payment" link | C01, C05 | release-0-2-2.test.ts (VP-2, VP-3) | Tested |
| CL-DPDP-09 | Payment only via Moneypenny credits; no direct Razorpay | C22 | git grep: no Razorpay key in repo (9d51a5e) | Partly; live payment owner-only |
| CL-DPDP-10 | Firm journey: Discover, Decide, Do, sign-in, one assessment | C13, C14-C21 | none yet | NOT STARTED |
| Console 1-12 | Sign-in: magic link, rate limit, lock, roles, audit | C10, C11, C12 | dpdp-app/src/lib/console-auth.test.ts (963 tests pass on 924c1d8) | Rules tested; UI and server NOT STARTED |
| DEC-P07-003 | Magic link only; roles admin, officer, viewer; server-side | C10, C11, C12 | console-auth.ts; db/console file | Rules tested; roles table BLOCKED (owner apply) |
| DEC-P07-004 | RLS accepted in owner-apply file | C12 | db/console/0001_console_roles.sql header | Document only |
| DEC-P07-005 | Lock fixed 15 min; plus-tag removed for rate limit | C10 | console-auth.ts (PR #12 88b2bbe) | Tests on PR #12; CI pending |
| DEC-P07-001 | No internal documents public | repo | repo private (DEC-P07-002) | Owner decision recorded |
