# Major audit findings: status (DPDP, 13 Dec 2026)

Built from the DPDP audit reports and audit notes. Each major is listed with its status and the PR that fixed it (if fixed). Status is what was checked on main or on the named head; "OPEN" items block step 82.

| # | Source | Major finding | Status | Fixed by / evidence |
|---|---|---|---|---|
| 1 | PR 7 audits A and B (F1, B1); audit-dpdp-4ad284b V-1 | Personal Gmail address in workers/dpdp-inbound-mail/wrangler.toml (FALLBACK_FORWARD_TO) and README | ACCEPTED FOR NOW BY OWNER (plan section 26), not replaced. Needs owner confirmation in writing before it counts as accepted for step 82. Step 70 stays NO. | Owner item (see SCREEN_WORDING_OWNER_ITEMS.md, step 70) |
| 2 | PR 7 audit A F2, audit B 2 | release-0-2-3.test.ts passed when the sign-in mail route file was missing | FIXED | PR #7 commit 31f315dd. Now expects the file (release-0-2-3.test.ts lines 143-146). |
| 3 | Page-mark audit, 0c0b0aa (MAJOR); audit-dpdp-4ad284b V-3 | Static page mark lacked translate="no" and notranslate | FIXED | PR #7 commit 53019612 (mark carries the attributes) and PR #8 commit dcecf3e (every page). Test: mark139-mail.test.ts "every page mark carries lang hi...". |
| 4 | PR 7 audit A F-2 | public-surface.test.ts: test deleted so the file loads (Next.js-host check) | OPEN | Comment at public-surface.test.ts line 42 still says the test was removed. Not restored on main. |
| 5 | PR 7 F-3; PR 2235 F-2 and C-2 | Two copies of the 139 mark helper with different idempotency rules (veridian supabase/functions/_shared/mark139.ts and the compliance-tracker copy in PR 2235) | OPEN (cross-repo) | Not reconciled. Needs one implementation. |
| 6 | audit-dpdp-4ad284b V-2 | withMark139Html returns the body unchanged if ANY mark139 class is present, so a misplaced mark is left in place | OPEN | mark139.ts: MARK_139_CLASS_RE check at the top of withMark139Html. Not fixed. |
| 7 | PR 2235 F-3; C-1 | Version drift: this mark helper says 0.2.5 on the PR 2235 side, 0.2.7 on veridian | OPEN (cross-repo) | Veridian header says 0.2.7. The PR 2235 copy was not reconciled. |
| 8 | PR 2235 F-4; PR 7 F-4 | Function name mismatch: PR 2235 calls withMark139HtmlAtTop, the check expects withMark139Html | OPEN (cross-repo) | Veridian side is consistent. PR 2235 side not reconciled. |

## Step 82 result
- NOT all majors are fixed or accepted in writing. Items 4, 5, 6, 7 and 8 are OPEN. Item 1 needs owner confirmation in writing.
- Step 82 stays NO. Closing it needs items 4-8 fixed (or accepted by the owner in writing) and item 1 confirmed by the owner.
