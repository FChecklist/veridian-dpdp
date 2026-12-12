# Screen register: DPDP (P07)

Screens on main (refreshed 12 Dec 2026, after PR #17 merged as bf4e24b). Console screens: only the sign-in screen view-model exists; no browser screen is built and no route serves it.

| Screen ID | Route or file | Component | Status |
|---|---|---|---|
| S01 | / (dpdp-app/index.html) | C01 | VERIFIED COMPLETE (live 200) |
| S02 | /pricing/ (dpdp-app/public/pricing/index.html) | C08 | IMPLEMENTED - NOT VERIFIED (PR #11 pending release) |
| S03 | /terms/, /privacy/, /refund/, /shipping/, /disclaimer/, /subprocessors/, /contact/ | C05 | IMPLEMENTED - NOT VERIFIED |
| S04 | 404 page (dpdp-app/public/404.html) | C01 | IMPLEMENTED - NOT VERIFIED |
| S05 | Console sign-in screen: state messages only (dpdp-app/src/lib/console-signin-view.ts, PR #17 merged bf4e24b) | C13 | IN PROGRESS (view-model only; no browser screen, no route) |
| S06 | Console screens for modules (notice, consent, data requests, grievance, breach register, children's consent, retention, audit evidence) | C14-C21 | NOT STARTED |
| S07 | Billing panel (dpdp-app/src/components/BillingPanel.tsx) | C22 | IMPLEMENTED - NOT VERIFIED (payments off) |
