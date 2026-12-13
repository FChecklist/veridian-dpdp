# Component wiring map: DPDP (P07)

Plain English: which component calls which. Arrows show who calls whom. Only links that exist in code are written.

- Public pages (C01, C05, C08) are static files served by Cloudflare Pages. They call the health route (C06) and show the version (C07). They do not call the console.
- Page mark (C02) is written into every page by the page generator and checked by scripts/check-two-doors.mjs (CI).
- Outbound mail: mail functions (C03, C04, C23, C24) use supabase/functions/_shared/mark139.ts and billing-mail.ts. The sign-in mail route (C09) is in another repo (BLOCKED).
- Console rules (C10, C11) are pure functions in dpdp-app/src/lib/console-auth.ts (merged f88dc68, a1a04e9).
- Sign-in server logic (C10) is dpdp-app/src/lib/console-signin-service.ts (merged 7b2da24). It takes an injected store. The store adapter is dpdp-app/src/lib/console-signin-store.ts (PR 23). Route handler: dpdp-app/src/lib/console-signin-route.ts (PR 22).
- Guards (C10, C11): dpdp-app/src/lib/console-guards.ts (per-IP and global limits, recipient authorisation; merged 7b25d79). Called by the route handler above.
- Sign-in screen states (C13): dpdp-app/src/lib/console-signin-view.ts (merged bf4e24b). Sign-in page model and component (PR 21): dpdp-app/src/lib/console-signin-page.ts, dpdp-app/src/components/SignInPage.tsx. Not mounted.
- Mounted routes (PR 25, flag OFF): dpdp-app/functions/api/console/signin/request.ts and use.ts, helper dpdp-app/functions/api/console/_signin-wiring.ts. They answer 404 while CONSOLE_SIGNIN_ROUTE_ENABLED (console-signin-route.ts) is false. liveDeps returns null, so an enabled flag fails closed with 503. Nothing is live.
- Chain (code exists; live wiring not configured): Pages Function -> route handler (handleSignInRequest, handleSignInUse) -> service (requestSignInLink, consumeSignInLink) -> guards and rules -> store adapter -> database. Migrations: db/console/0001_console_roles.sql and 0002_console_signin_tables.sql, applied to verdian-ai on 13 Dec 2026 (DEC-P07-011) (owner step).
- Roles table (C12) and the four sign-in tables (db/console/0002) are APPLIED to verdian-ai (13 Dec 2026, DEC-P07-011, five tables with RLS verified). Nothing in the app reads the roles table yet (grep: no reference). The retention prune (db/console/0003) is NOT applied and NOT scheduled.
- Money (C22) is behind a server switch: the dpdp-pay function returns 503 when off (dpdp-app/src/lib/api.ts).
- Consent and data-request screens (steps 20-22, 25-26): dpdp-app/src/lib/console-screens.ts and dpdp-app/src/components/ConsentScreen.tsx, DataRequestScreen.tsx. Rules: dpdp-app/src/lib/module-guards.ts. Not mounted; flag OFF; words are placeholders (docs/technical/SCREEN_WORDING_OWNER_ITEMS.md).
- Deploy: dpdp-app-deploy.yml runs only when dispatched by hand; it builds dpdp-app and deploys to Cloudflare Pages.

Gaps (see projects/P07/NEXT_ACTIONS.md): no live database client or mail sender wired for console sign-in (liveDeps returns null); no console page mounted; sign-in mail route source not in this repo.
