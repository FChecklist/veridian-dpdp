# Testing history: veridian-dpdp (P07 DPDP, dpdp.veridian-aios.com)

Last updated 17 Dec 2026.

## 1. Scope and sources

- **Product.** P07 DPDP, live at dpdp.veridian-aios.com. Repo `FChecklist/veridian-dpdp`, default branch `main`. The app is in the `dpdp-app/` folder.
- **Window.** 18 Oct 2026 to 17 Dec 2026. GitHub run dates are UTC dates.
- **Master note.** https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md (section 8 covers this product; the branch is on `FChecklist/ops-register` pull request 286, not merged).
- **Registry.** Rows 50, 51, 57, 58, 73, 74, 82, 83 and 107 in `tests.csv` (ops-register), and structured row 123. "Row N" means line N of that file.
- **CI source.** Per-repo GitHub Actions snapshot taken 17 Dec 2026 (`gh run list`). Counts are runs, not test cases.
- **Audit files.** Named in master note section 16 (folder `audit-reports-p07`). Not opened for this document.
- **Related file in the repo.** `dpdp-app/TEST-REPORT.md` exists. It is not under `docs/` and was not changed.
- **Repo's own test commands.** Section 6.

## 2. Dated test and check runs

Layer names follow the master note. CI layers cover the `dpdp-app` workflow jobs (typecheck, lint, unit, build, key scan and e2e).

| Date | Layer | What | Count or result | Commit | Source |
|---|---|---|---|---|---|
| 2026-12-12 | unit, typecheck, lint, build, key scan, e2e (CI) | PR 8, first run with fixtures | 941 run, 1 FAIL (sender pin test). Fixed in next commit | ec57a1f25 | row 50; run 48933563046 |
| 2026-12-12 | unit, typecheck, lint, build, key scan, e2e (CI) | PR 8, fixed | 941 pass, 0 fail, 61 files; e2e job success | 0c0b0aa59 | row 51; run 48933690755 |
| 2026-12-12 | unit, typecheck, lint, build, key scan, e2e (CI) | PR 8 head | 942 pass, 0 fail, 61 files | 5fbc0a5e5f4 | row 57; run 48934501526 |
| 2026-12-12 | live smoke check | Version 0.2.7 live after deploy | version 0.2.7; health ok; pages `/`, `/terms/`, `/privacy/`, `/sitemap.xml` 200 | 5fbc0a5e5 | row 58; deploy run 48936333177 |
| 2026-12-12 | unit, typecheck, lint, build, key scan, e2e (CI) | PR 14 head | 963 pass, 0 fail, 62 files | 253d237 | row 73; run 48949159802 |
| 2026-12-12 | live smoke check | Version 0.2.8 live after deploy | version 0.2.8; health ok; pages 200; footer and pricing label live | 253d237 | row 74; deploy run 48949975949 |
| 2026-12-12 | unit, typecheck, lint, build, key scan, e2e (CI) | PR 19 head | success | 6ce8d4b | row 82; run 48969242836 |
| 2026-12-12 | live smoke check | Version 0.2.9 live after deploy | version 0.2.9; health ok; pages 200; footer and label live | 6ce8d4b | row 83; deploy run 48970283311 |
| 2026-12-17 | unit and build (CI) | Version 0.2.10 bump head | 1312 PASS, 0 fail on CI Linux (bun 1.4.5) | e1d1f3811f2 | row 107 |
| 2026-12-17 | unit and build (local, Windows) | Same code on 59c3fa9 | 10 FAIL, 6 errors. Recorded as environment cause; not reproduced on CI. Cause unproven | 59c3fa9 | row 107 |
| 2026-12-17 | ci (dpdp-app) | `main` head, release 0.2.10 (#52) | success | 1e1381ccc | run 49980102015 (repo data snapshot) |
| 2026-12-17 | independent audit | AUDIT-A-DELTA on e1d1f38 | PASS | e1d1f38 | master note section 16 |
| 2026-12-17 | independent audit | AUDIT-B-DELTA on e1d1f38 | FAIL | e1d1f38 | master note section 16 |
| 2026-12-17 | independent audit | AUDIT-B2-DELTA on e1d1f38 | PASS | e1d1f38 | master note section 16 |

## 3. CI run counts per workflow in window

Source: `gh run list` snapshot of 17 Dec 2026 (repo data file). All 236 runs fetched are in the window.

| Workflow | In window | Success | Failure | Cancelled or skipped | Oldest to newest (UTC) |
|---|---|---|---|---|---|
| dpdp-app | 233 | 125 | 53 | 55 | 2026-11-03 to 2026-12-17 |
| dpdp-app deploy (Cloudflare Pages only) | 3 | 3 | 0 | 0 | 2026-12-12 to 2026-12-12 |

No runs of `dpdp-live-smoke.yml` or `dpdp-site-health.yml` (both present in this repo) appear in the snapshot. See section 8.

## 4. Latest run per workflow

| Workflow | Date and time (UTC) | SHA | Branch | Result | Run |
|---|---|---|---|---|---|
| dpdp-app | 2026-12-17 05:00 | 1e1381ccc593deb6bf5bd65fb7bb0748d01f75bc | main | success | https://github.com/FChecklist/veridian-dpdp/actions/runs/49980102015 |
| dpdp-app deploy (Cloudflare Pages only) | 2026-12-12 11:45 | 6ce8d4b2a96f360b68eef5549aa4daeb442c8bca | feat/p07-release-0-2-9 | success | https://github.com/FChecklist/veridian-dpdp/actions/runs/48970283311 |

## 5. Known failures and flaky results

- **In this repo.** `dpdp-app` had 53 failed and 55 cancelled runs in window. Causes are not recorded in the master note.
- **Version 0.2.10 bump.** Master note section 8 says commit 91691d9cd (version bump on 59c3fa9) failed in CI, run 49977242137. That run is not in the snapshot: unverified. The release commit 1e1381ccc (#52) passed.
- **Flaky, PR 8.** The first run had one failing sender pin test (rows 50 and 51), fixed in the next commit (0c0b0aa59). The master note lists it as flaky.
- **Local Windows run.** 10 fail and 6 errors on 59c3fa9 (row 107). Attributed to the environment; not reproduced on CI.
- **Outside this repo (owner-named).** The "DPDP live smoke" workflow in `FChecklist/compliance-tracker` failed 60 of 60 runs in window, latest 17 Dec 2026 11:40 UTC on SHA 26a54815a (run 50044470837) at `node dpdp-app/scripts/live-smoke.mjs` against the deployed site. The "DPDP site health" workflow in compliance-tracker failed 42 of 138 runs, latest run 50057237655 (17 Dec 2026 12:52 UTC). These runs are counted in the compliance-tracker testing history, not here.

## 6. How to run each suite

Commands are listed from `dpdp-app/package.json`, the README "Run and test locally" section and `.github/workflows/dpdp-app-ci.yml`. They were not run for this document.

| Suite | Command (run in `dpdp-app/`) | Where it is defined |
|---|---|---|
| Install | `bun install` (CI: `bun install --frozen-lockfile`) | README, CI |
| Typecheck | `bun run typecheck` | `package.json`, CI |
| Lint | `bun run lint` | `package.json`, CI |
| Unit and integration | `bun test` | `package.json`, README, CI |
| Build | `bun run build` (runs typecheck, facts and home checks, `vite build`, PWA build, sitemap, public-surface, claims and two-doors checks) | `package.json`, README |
| Bundle key scan | `bun run scan-bundle` (`node scripts/scan-bundle.mjs`) | `package.json`, CI |
| E2E (Playwright, mock mode) | `VITE_MOCK=1 bun run build`, then `bunx playwright test` (CI sets `VITE_MOCK=1` for the build) | `.github/workflows/dpdp-app-ci.yml`, job "dpdp-app e2e" |
| Other checks | `bun run check:public-surface`, `bun run check:claims`, `bun run check:two-doors`, `bun run check:home`, `bun run check:facts` | `package.json` |
| Live smoke (manual, deployed site) | `node dpdp-app/scripts/live-smoke.mjs <site URL>` (run from repo root) | `.github/workflows/dpdp-live-smoke.yml` |
| Site health (manual, deployed site) | `node dpdp-app/scripts/site-health.mjs <site URL>` (run from repo root) | `.github/workflows/dpdp-site-health.yml` |

The README says the live-smoke and site-health workflows run by hand only.

## 7. Gaps and owner test steps still open

- **Fallback mail address and personal-contact item.** Owner steps (A5 and D4, as cited in master note section 8). Open.
- **Source gap.** The DPDP 0.2.3 source is recorded as missing in `portfolio/PORTFOLIO_INVENTORY.md` (master note section 8).
- **Security.** No SAST, DAST or pen-test record in the registry for this product (master note section 20). The bundle key scan runs in CI; its results are not recorded separately: unverified.
- **Performance.** No budget or load measurement (master note section 20).
- **Real devices.** No device record for this product.

## 8. Source problems and unverified values

- **Workflow runs in the wrong repo.** Master note section 8 counts "DPDP live smoke" (60 runs) and "DPDP site health" (138 runs) under compliance-tracker. This repo also contains `dpdp-live-smoke.yml` and `dpdp-site-health.yml`, and its README says they run by hand only. The snapshot shows no runs of them in this repo in window.
- **Run 49977242137.** Cited in master note section 8 as the failed 0.2.10 bump; not in the snapshot (unverified).
- **Local count vs CI count.** Row 107 gives 1312 on CI and 10 fail and 6 errors locally. Not reconciled.
- **Audit files.** Cited from master note section 16 only.

## 9. Master note

https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md
