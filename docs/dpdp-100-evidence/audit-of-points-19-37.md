AUDIT: PASS

# Audit of docs/dpdp-points-19-37.md (DPDP-100 step 077)

Independent claim-by-claim check on 25 Dec 2026 of `main` at `a63c62d`. Code was read; live checks were read-only SELECTs on function definitions, column names, schedules and row counts. No personal data was read or printed, nothing was written, and no tests were run.

**Result:** 72 claims: 66 confirmed, 4 wrong, 2 UNKNOWN.

"Confirmed" for a Missing or "no ... found" claim means the same search found nothing. Proposed requirement sentences, "Reuse" and "Smallest change" lines are proposals, not claims, and were not scored.

## Re-audit of the corrections (PR 89)

PR 89 at `b4a5d2be60af15f8fc3869a8dc0d338ac901a81e` (docs only, one file): **PASS**. All 4 wrong claims are fixed: point 34 status and gap, the counts and area table, and the point 28 line reference. The counts add up to 19. The new line references were checked. The UNKNOWNs are stated as such.

Line 1 applies to the document as corrected at that head; it takes effect on `main` when PR 89 is merged. The claim table below records the first pass on `a63c62d`.

## Corrections found in the first pass (all made in PR 89)

1. Point 34: change Met to Partial. The pack does not say when the weekly record is cut short.
2. Counts: Met 4, Partial 12, Missing 3; the 34 to 37 row becomes 0 / 3 / 1.
3. Point 28: cite `db/pending-migrations/0776_dpdp_policy_text.sql:34` to 57, not line 16.

## Claims

| # | Point | Claim | Verdict | Evidence |
|---|---|---|---|---|
| 1 | Head | The owner's original text for 19-37 was not supplied | CONFIRMED | ops-register project-1526/DPDP-100/DPDP-100-SUMMARY.txt:16 |
| 2 | Head | Read from main at fc1b329 | CONFIRMED | git diff fc1b329..a63c62d changes only docs/dpdp-points-19-37.md |
| 3 | Head | No tests run and no database queried by the author | UNKNOWN | a statement about how the review was done; no record can show it |
| 4 | Head | db/reference-migrations-* are reference copies from compliance-tracker | CONFIRMED | db/reference-migrations-from-compliance-tracker/README.md:3 |
| 5 | Head | Deployment or live-database state is UNKNOWN for every point | CONFIRMED | true as a statement of the repo-only review; this audit adds live results below |
| 6 | Head | Counts: Met 5, Partial 11, Missing 3; area table | WRONG | matches the body as written, but point 34 is Partial (see below): Met 4, Partial 12, Missing 3; row 34-37 is 0 / 3 / 1 |
| 7 | 19 | Status Missing | CONFIRMED | no request form or anonymous submit path found; live: no public function that submits a request |
| 8 | 19 | Page is served; reply-times text; no form | CONFIRMED | dpdp-app/src/lib/client-page.ts:50, :16, :52 (GET and HEAD only) |
| 9 | 19 | Request logging is for a signed-in member and takes no reply contact | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:317, :336 |
| 10 | 20 | Status Met; gap none | CONFIRMED | log, due date, close and screen all present; live functions exist |
| 11 | 20 | Log, 90 days, close with outcome | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:317, :350, :366-392 |
| 12 | 20 | Screen and call | CONFIRMED | dpdp-app/src/components/ProvePanel.tsx:232; dpdp-app/src/lib/api.ts:202 |
| 13 | 21 | Status Partial | CONFIRMED | see the next rows |
| 14 | 21 | Daily list holds rights requests within 10 days; grievances are not read | CONFIRMED | db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql:502, :547-551; live function has no grievance read; daily job scheduled and active |
| 15 | 21 | The list is e-mailed | CONFIRMED | supabase/functions/dpdp-monday-email/index.ts:482-490 (cited :484) |
| 16 | 21 | On-screen "reply date passed" note only | CONFIRMED | dpdp-app/src/components/ProvePanel.tsx:255 |
| 17 | 21 | No first-reply date and no 14-day flag | CONFIRMED | no such column (live) or code; db/pending-migrations/0787_dpdp_reply_14_days.sql:1-11 covers own-data requests only |
| 18 | 22 | Status Met; no gap for steps through the product | CONFIRMED | log, update, close refusal and screen present |
| 19 | 22 | Log with 72-hour deadline; update; closed record refused | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:199, :239, :248, :269 |
| 20 | 22 | Screen | CONFIRMED | dpdp-app/src/components/ProvePanel.tsx:188 |
| 21 | 23 | Status Partial | CONFIRMED | detailed report missing from the alert condition |
| 22 | 23 | Condition looks at first report and notice to people only | CONFIRMED | db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql:530; live function has the same condition |
| 23 | 23 | Detailed-report date exists | CONFIRMED | db/reference-migrations-from-compliance-tracker/0726_dpdp_breach_rule7_fields.sql:20 |
| 24 | 24 | Status Partial | CONFIRMED | see the next rows |
| 25 | 24 | Four fields exist | CONFIRMED | db/reference-migrations-from-compliance-tracker/0726_dpdp_breach_rule7_fields.sql:27-30; live columns exist |
| 26 | 24 | Update records that people were told and does not fill the four fields | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:248, :296 |
| 27 | 24 | No screen or function fills them; no printable notice; no count sent | CONFIRMED | search of db, supabase, dpdp-app/src; live: no function body names the four fields |
| 28 | 25 | Status Missing | CONFIRMED | live: no function inserts a campaign or link |
| 29 | 25 | Tables only; answer page exists | CONFIRMED | db/reference-migrations-from-compliance-tracker/0415_dpdp_phase1_schema.sql:81, :101; dpdp-app/src/components/TokenPages.tsx:249 (comment from :246) |
| 30 | 25 | No file creates a campaign or issues a link (marked UNKNOWN) | CONFIRMED | same search finds none outside db/tests |
| 31 | 26 | Status Met | CONFIRMED | withdraw path present; live function exists |
| 32 | 26 | Withdraw adds a new record, same link, works after expiry | CONFIRMED | db/reference-migrations-from-compliance-tracker/0752_dpdp_own_rights.sql:84-110 (no expiry test); dpdp-app/src/lib/api.ts:889-891 |
| 33 | 26 | Usable only once links can be issued | CONFIRMED | follows from point 25 |
| 34 | 27 | Status Partial | CONFIRMED | see the next rows |
| 35 | 27 | Counts all child campaigns of the organisation | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:260-265 |
| 36 | 27 | Children mark on a register line and on a campaign | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:89; db/reference-migrations-from-compliance-tracker/0725_dpdp_consent_page_purposes_guardian_withdraw.sql:19 |
| 37 | 27 | Not per data set; no exemption reason; no links; guardian not verified | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:262-264; no exemption field found; guardian details are typed by the person (db/reference-migrations-from-compliance-tracker/0752_dpdp_own_rights.sql:73-77) |
| 38 | 28 | Status Partial | CONFIRMED | policy text and public page exist; no notice-read record |
| 39 | 28 | Versioned policy text at 0776:16 | WRONG | db/pending-migrations/0776_dpdp_policy_text.sql:16 is the role-check function; the versioned save is :34-57 |
| 40 | 28 | Public page tied to a version | CONFIRMED | db/pending-migrations/0778_dpdp_public_page.sql:30 |
| 41 | 28 | 0771:18 is a welcome acknowledgement | CONFIRMED | db/pending-migrations/0771_dpdp_events_without_email.sql:17-18 |
| 42 | 28 | No notice-read record or sending step (marked UNKNOWN) | CONFIRMED | search finds none |
| 43 | 29 | Status Met; gap none | CONFIRMED | three states, proof count, screen and edit present |
| 44 | 29 | Three states; signed without proof counted | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:98; db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:487-489 |
| 45 | 29 | List and edit screens | CONFIRMED | dpdp-app/src/components/ProvePanel.tsx:172-179; dpdp-app/src/components/IcpWeek.tsx:236 |
| 46 | 30 | Status Partial | CONFIRMED | no start date and no job that creates the task |
| 47 | 30 | Retention period; deletion task logged by hand | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:93; db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:399 |
| 48 | 30 | 0724 sweep is of system records, not register lines | CONFIRMED | db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:62 |
| 49 | 30 | No start date and no task-creating job | CONFIRMED | live: register has a period and a note only |
| 50 | 31 | Status Partial; no told-on date and no block on closing | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:435-462; live: no told or informed column |
| 51 | 31 | Register line has recipients | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:95 |
| 52 | 32 | Status Partial; only the check job exists | CONFIRMED | no inside/outside India field in code or live register |
| 53 | 32 | Check jobs for firm and institution | CONFIRMED | db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:57, :87 |
| 54 | 32 | Register fields have no India location | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:89-100 |
| 55 | 33 | Status Partial | CONFIRMED | see the next rows |
| 56 | 33 | Safeguard jobs | CONFIRMED | db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:50, :51, :80, :81 |
| 57 | 33 | Proof accepts a job reference; proof screen exists | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:151-154; dpdp-app/src/components/ProvePanel.tsx:106 |
| 58 | 33 | No job choice on the screen and no renewal date | CONFIRMED | dpdp-app/src/components/ProvePanel.tsx:108 (input has no job id); live: no renewal or expiry column |
| 59 | 34 | Status Met | WRONG | the requirement says the pack states when a list is cut short. The weekly record is cut at 200 rows (db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:682-684) and the cut-short flag covers only proofs, breaches and deletions (:658-660). Live function is the same. Correct status: Partial |
| 60 | 34 | Gap: none found by reading | WRONG | gap: add the weekly record to the cut-short flag (no organisation has weekly rows on live today, so nothing is cut short now) |
| 61 | 34 | Pack, flag, chain check and contact statement at the cited lines; screen | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:633, :658, :685, :690; dpdp-app/src/components/ProvePanel.tsx:52, :85 |
| 62 | 34 | No pack was generated in the review | UNKNOWN | statement about the review; this audit generated none either (read-only, no personal data) |
| 63 | 35 | Status Missing; none of the four risk counts | CONFIRMED | db/pending-migrations/0781_dpdp_my_clients_pending_since.sql:26-54 returns no risk count |
| 64 | 35 | No urgency sort; list ordered by creation date | CONFIRMED | db/pending-migrations/0781_dpdp_my_clients_pending_since.sql:54; dpdp-app/src/components/CaClients.tsx:220 renders server order (a waiting-age sort in lib/dashboard-rules.ts:66 is not used by the screen) |
| 65 | 35 | Cited progress line and table | CONFIRMED | db/pending-migrations/0781_dpdp_my_clients_pending_since.sql:31; dpdp-app/src/components/CaClients.tsx:177 |
| 66 | 36 | Status Partial | CONFIRMED | sign-off exists; no stored pack |
| 67 | 36 | Append-only weekly record; sign-off button and step | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:122, :178; dpdp-app/src/components/IcpWeek.tsx:116; db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:517 |
| 68 | 36 | No stored copy or hash, no chosen period, no firm-reviewer remarks | CONFIRMED | db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:742-762 stores counts and an optional note for the current week; the sign-off button sends no note (dpdp-app/src/components/IcpWeek.tsx:76) |
| 69 | 37 | Status Partial | CONFIRMED | see the next rows |
| 70 | 37 | Start, export, deletion, 30 days, History kept | CONFIRMED | db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:210, :235, :134, :28, :55, :121 |
| 71 | 37 | Platform operator only | CONFIRMED | db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:219, :245 |
| 72 | 37 | No owner-run exit, owner screen or removal of the firm | CONFIRMED | no such function or screen found; dpdp_owner_downgrade_firm changes the plan only (db/reference-migrations-from-compliance-tracker/0735_dpdp_test_live_mode_profile_capture.sql:1078) |

## Live database, added by this audit

The functions and tables that points 20, 22, 26, 29, 34 and 36 rest on exist on the live database, as do the policy and public-page items of point 28. This shows presence only, not that the screens work end to end.
