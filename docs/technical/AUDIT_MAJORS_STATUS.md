# Major audit findings: status and fix needed (DPDP, 13 Dec 2026)

Each major from the DPDP audit reports, with its status on main and what fixes it. "Builder fix" = a builder can fix it in this repo with tests and audits. "Owner" = the owner decides or confirms in writing. "Coordinator" = the change is in another repo (compliance-tracker) or needs the coordinator's gate.

| # | Source | Major | Status | Fixed by | What fixes it / who |
|---|---|---|---|---|---|
| 1 | PR 7 audits A and B (F1, B1); audit-dpdp-4ad284b V-1 | Personal Gmail in workers/dpdp-inbound-mail/wrangler.toml (FALLBACK_FORWARD_TO) and README | ACCEPTED FOR NOW by the owner (plan section 26); not replaced | - | Owner (written confirmation needed, see the owner list): replace with a role address, then the builder changes the two files in one PR. |
| 2 | PR 7 audit A F2, audit B 2 | release-0-2-3.test.ts passed when the sign-in mail route file was missing | FIXED | PR #7 commit 31f315dd | - |
| 3 | Page-mark audit 0c0b0aa (MAJOR); audit-dpdp-4ad284b V-3 | Static page mark lacked translate="no" and notranslate | FIXED | PR #7 commit 53019612; PR #8 commit dcecf3e | - |
| 4 | PR 7 audit A F-2 | public-surface.test.ts: the Next.js-host test was deleted so the file loads | OPEN, owner choice: ACCEPT (this PR) or RESTORE (veridian PR #41). Merge only one. | - | ACCEPT option: the owner accepts in writing that the Next.js-host edition-landings test stays removed. Its host file is in compliance-tracker only. Reply ACCEPT or RESTORE. |
| 5 | PR 7 F-3; PR 2235 F-2 and C-2 | Two copies of the 139 mark helper with different idempotency rules (veridian supabase/functions/_shared/mark139.ts and the compliance-tracker copy in PR 2235) | OPEN | - | Coordinator (compliance-tracker repo): reduce the PR 2235 copy to the veridian implementation, or the reverse. Veridian side is now the correct one (PR #36). |
| 6 | audit-dpdp-4ad284b V-2 | withMark139Html left a misplaced mark in place | FIXED in PR #36 (open, awaiting merge after audits) | PR #36 | Merge after two PASS audits. |
| 7 | PR 2235 F-3; C-1 | Version drift: the PR 2235 helper says 0.2.5, veridian says 0.2.7 | OPEN (other repo) | - | Coordinator: set one version in the compliance-tracker copy. Veridian header already says 0.2.7 and matches dpdp-app/package.json. |
| 8 | PR 2235 F-4; PR 7 F-4 | Function name mismatch: PR 2235 calls withMark139HtmlAtTop; the check expects withMark139Html | OPEN (other repo) | - | Coordinator: rename the call in the compliance-tracker handler to withMark139Html. Veridian side is consistent. |

## Step 82 result
- Items 4, 5, 7 and 8 are OPEN. Item 6 is fixed in PR #36 once it merges. Item 1 is accepted for now and needs the owner's written confirmation.
- Step 82 stays NO until items 4, 5, 7 and 8 are fixed or accepted by the owner in writing, and item 1 is confirmed in writing.

## Item 4 ACCEPT option (ready for the owner to pick)
If the owner replies ACCEPT, the owner accepts in writing that the removed Next.js-host edition-landings test stays removed (the host file exists only in compliance-tracker). Merging this PR records that acceptance; step 82 item 4 then counts as accepted.
