# Component wiring map: DPDP (P07)

Plain English: which component calls which. Arrows show who calls whom. Only links that exist in code are written.

- Public pages (C01, C05, C08) are static files served by Cloudflare Pages. They call the health route (C06) and show the version (C07). They do not call the console.
- Page mark (C02) is written into every page by the page generator and checked by scripts/check-two-doors.mjs (CI).
- Outbound mail: mail functions (C03, C04, C23, C24) use supabase/functions/_shared/mark139.ts and billing-mail.ts. The sign-in mail route (C09) is in another repo (BLOCKED).
- Console rules (C10, C11) are pure functions. They have no caller yet. The server handler that calls them is not built (NOT STARTED).
- Roles table (C12) is a file only. Nothing reads it (grep: no reference). Owner applies it.
- Money (C22) is behind a server switch: the dpdp-pay function returns 503 when off (dpdp-app/src/lib/api.ts).
- Deploy: dpdp-app-deploy.yml runs only when dispatched by hand; it builds dpdp-app and deploys to Cloudflare Pages.

Gaps (see projects/P07/NEXT_ACTIONS.md): no server handler for console sign-in; no console UI; sign-in mail route source not in this repo.
