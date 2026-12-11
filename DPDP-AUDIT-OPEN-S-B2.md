# Open audit findings, release S-B2 (PR #7 and PR #2235)

Status: every finding below is **open, needs partner-laptop test slot**. No code finding was fixed in this branch. The partner laptop is not available for this work (Games has first claim), so no test has been run for any fix.

Sources (side-session notes, folder `side-session-notes\local_053044b8-0313-401d-8fd0-c7175b4783a9\`):

- `audit-A-2235-dpdp5301961.md` and `audit-B-2235-dpdp5301961.md`: audit of PR #2235 at 9eaaa33a and PR #7 at 5301961 (the current heads). These are the primary source.
- `audit-A-dpdp-7.md` and `audit-B-dpdp-7.md`: audit of PR #7 at **abdfe74**, an older head. These are listed separately as **stale until re-checked at 5301961**.

File:line references are as the auditors gave them. Repo prefix is given where the finding is in the other repo.

## PR #7, veridian-dpdp, head 5301961 (`release/dpdp-0.2.3-base`)

| # | Severity | Where (file:line) | Finding | Status |
|---|---|---|---|---|
| 7-1 | Critical (blocks merge) | CI job `dpdp-app (typecheck, lint, test, build, bundle key scan)`, run 48794038846, job 150014350793. Failing tests: `dpdp-app/src/lib/release-0-2-3.test.ts:146-147`, `dpdp-app/src/lib/guide/guide.test.ts:84`, `dpdp-app/src/lib/referral-chain.test.ts:104`, plus the single-published-address tests | 9 tests fail. Causes: files missing from this public-safe tree (`drizzle/0610`, `drizzle/0655`, `src/app/dpdp/_components/DpdpMarketingPage.tsx`, `../supabase/functions/dpdp-auth-send-email/handler.ts`). The base branch was red for the same reason, so the PR leaves the tree red. | open, needs partner-laptop test slot |
| 7-2 | Major | `dpdp-app/src/lib/public-surface.test.ts:42` (import) and `:72-81` (test "the edition landings are public on the Next.js host too") | Test deleted so the file loads. The CHANGELOG says the same test lives in compliance-tracker. The auditor confirmed it there (`dpdp-app/src/lib/public-surface.test.ts:72` in compliance-tracker) but did not run it. Coverage is moved, not kept. | open, needs partner-laptop test slot |
| 7-3 | Major | `supabase/functions/_shared/mark139.ts:36-38` | Two copies of the mail mark helper with different rules. Here `withMark139Html` leaves a misplaced mark in place. The compliance-tracker copy (PR #2235) moves it to the top. Must be one implementation. | open, needs partner-laptop test slot |
| 7-4 | Major | `dpdp-app/src/lib/release-0-2-3.test.ts:147` | The test expects `withMark139Html` in `dpdp-auth-send-email/handler.ts`. PR #2235 calls `withMark139HtmlAtTop` (handler.ts:76, 85). The name must be aligned. | open, needs partner-laptop test slot |
| 7-5 | Major | `dpdp-app/src/lib/public-surface.mjs:158-171` (not changed by PR) | Page mark lacks `translate="no"` and `notranslate` (owner GATES rule 7). Same finding as 2235-1. A fix exists on `fix/dpdp-mark-attrs-2026-12-11` in compliance-tracker (commit 91a433bb), but it is untested and this repo's copy is not changed. | open, needs partner-laptop test slot |
| 7-6 | Minor | `scripts/dpdp-inbox-placement.ts:134` | Calls Resend directly, bypassing `resendPayload`, so the test send gets no 139 mark. The new test only scans `supabase/functions`, so the gap is not caught. (Audit B. The PR's own test edit at line 42 and 118-119 adds the mark for the test send; the direct call at line 134 is not covered.) | open, needs partner-laptop test slot |
| 7-7 | Minor | `dpdp-app/src/lib/mark139-mail.test.ts:91-102` | "Every sender" test checks only that a call string exists, not that the send uses it. Also `:97` hard-codes a sender count `>= 7`, which goes stale silently. | open, needs partner-laptop test slot |
| 7-8 | Minor | `supabase/functions/_shared/mark139.ts:22-23` | Mark is 8px at 0.55 opacity; may be hard to read. Owner to confirm. | open, needs partner-laptop test slot |
| 7-9 | Minor | `supabase/functions/_shared/mark139.ts:3`, `scripts/dpdp-inbox-placement.ts:42`, `supabase/functions/_shared/billing-mail.ts:25` | Version comments disagree (0.2.7, 0.2.6, 0.2.5). Comments only. | open, needs partner-laptop test slot |
| 7-10 | Minor | PR title, `dpdp-app/src/lib/release-0-2-3.test.ts` comment | PR title says 0.2.4; code says 0.2.7 (`dpdp-app/package.json`, `public/version.json`, `src/lib/public-surface.mjs`). Test comment still refers to "the 0.2.5 changelog". | open, needs partner-laptop test slot |

Also to confirm (not a defect yet): the seller phone line in `supabase/functions/_shared/billing-mail.ts` is the company line per the facts file, not a personal number (audit B).

## PR #2235, compliance-tracker, head 9eaaa33a (`main`)

| # | Severity | Where (file:line) | Finding | Status |
|---|---|---|---|---|
| 2235-1 | High | `dpdp-app/src/lib/public-surface.mjs:171` | Page mark lacked `translate="no"` and `notranslate` (GATES rule 7). **Code change made** on `fix/dpdp-mark-attrs-2026-12-11` (commit 91a433bb), with a new test in `dpdp-app/src/lib/release-0-2-3.test.ts`. Not tested. | open, needs partner-laptop test slot |
| 2235-2 | Major | `supabase/functions/_shared/mark139.ts` (and `supabase/functions/dpdp-auth-send-email/handler.ts:76, 85`) | Helper is duplicated in veridian-dpdp (PR #7 finding 7-3) with different idempotency rules. Two copies will diverge at deploy. | open, needs partner-laptop test slot |
| 2235-3 | Major | `dpdp-app/CHANGELOG.md`; `dpdp-app/public/version.json`; `dpdp-app/package.json` | Version drift: 0.2.5 here, 0.2.7 in PR #7 for the same change family. One version is needed across registry, repo and database (CLAUDE.md section 3E). | open, needs partner-laptop test slot |
| 2235-4 | Minor | `supabase/functions/_shared/mark139.ts:32-41` | `withMark139Text("")` returns a mark-only text body; the HTML helper guards empty input but the text one does not. Decide and add a test if needed. | open, needs partner-laptop test slot |
| 2235-5 | Minor | `supabase/functions/_shared/mark139.ts:62-64` | `withMark139HtmlAtTop` is a wrapper used by one caller. Remove, or note why it is kept. | open, needs partner-laptop test slot |
| 2235-6 | Low | `dpdp-app/src/lib/release-0-2-2.test.ts:~160` | Regex still checks for the 0.2.3 CHANGELOG entry, so it no longer checks the top entry is current. Narrowed, not removed. | open, needs partner-laptop test slot |
| 2235-7 | Low | `dpdp-app/src/lib/release-0-2-3.test.ts:1` and describe titles | Renamed "0.2.3" to "0.2.4"; the 3 Dec release was 0.2.3, so the labels are wrong. | open, needs partner-laptop test slot |
| 2235-8 | Low | `dpdp-app/CHANGELOG.md` (0.2.5 Tests entry) | Claims 18 new tests in `supabase/functions/_shared/mark139.test.ts`; the file has 14 literal `test(` calls plus one loop. | open, needs partner-laptop test slot |
| 2235-9 | Low | `dpdp-app/CHANGELOG.md:15` | Says the page mark already carries `notranslate`. At 9eaaa33a `public-surface.mjs` did not, and audit B says the CHANGELOG discloses it as a follow-up. Inconsistent; update when 2235-1 is tested. | open, needs partner-laptop test slot |
| 2235-10 | Low (pre-existing) | `dpdp-app/src/lib/release-0-2-2.test.ts:56` | Deny-list `ADDRESS_WORDS` contains owner address fragments. Not a leak in output; the file is changed by this PR. | open, needs partner-laptop test slot |
| 2235-11 | Gate | CI at audit time | Unit Tests were still pending when audit B ran. Audit A saw Unit Tests and E2E pass. Re-check CI on the head before any merge. | open, needs partner-laptop test slot |

## Older head abdfe74 of PR #7 (stale: re-check at 5301961)

These findings came from audits of abdfe74, not 5301961. Each must be re-checked at the current head before it is treated as open.

| # | Severity | Where (file:line) | Finding | Status |
|---|---|---|---|---|
| old-1 | Major | `workers/dpdp-inbound-mail/wrangler.toml:34` | `FALLBACK_FORWARD_TO` holds a personal Gmail address. **Not changed in this branch**; needs owner decision on the destination (a verified role address). The README copies were replaced with a placeholder on this branch. | open, needs partner-laptop test slot (and owner decision) |
| old-2 | Major | `dpdp-app/src/lib/release-0-2-3.test.ts:145` (sign-in route check) | The check is skipped when the file is missing (`existsSync`), so the suite passes without checking sign-in mail. Sign-in mail is in compliance-tracker PR #2233/#2234. | open, needs partner-laptop test slot |
| old-3 | Minor | `dpdp-app/src/lib/public-surface.test.ts` (removed test) | Same as 7-2. | open, needs partner-laptop test slot |
| old-4 | Minor | `dpdp-app/CHANGELOG.md:11,13,22` | Contradictory test counts (835/9 vs 886/8/6); "0.2.4 -> 0.2.5" though the base is 0.2.3. | open, needs partner-laptop test slot |
| old-5 | Minor | `dpdp-app/src/lib/mark139-mail.test.ts:97` | Hard-coded count, see 7-7. | open, needs partner-laptop test slot |

## Deploy notes (from the audits, not re-verified here)

- The dpdp-app is a static Cloudflare Pages site; the deploy workflow is a no-op until the owner sets the Pages project and secrets (`dpdp-app/DEPLOY.md:57, 67-79`).
- Supabase function changes in PR #2235 touch nine importers listed in `supabase-deploy-impact-2233-2234.md`; every importer needs redeploy. No function is deployed by this branch.
