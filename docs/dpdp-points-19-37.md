# DPDP points 19 to 37: status on main, with evidence

**Status note (27 Dec 2026).** The table and per-point sections below describe `main` at `fc1b329`, before PRs #90, #91 and #93. Those PRs added work for the gaps listed here (migrations 0798 to 0800), released in 0.6.0 on 25 Dec 2026 according to `CHANGELOG.md`. The points have not been re-audited since, so do not read the Partial or Missing marks below as the current state. The public request form also needs the website settings described in `CHANGELOG.md` before it appears.

**The owner's original text for points 19 to 37 is not available.** It was not in any file supplied (ops-register `project-1526/DPDP-100/DPDP-100-SUMMARY.txt`). The requirement sentences below are proposed product requirements that continue from points 1 to 18. They are not a transcript, and their day and hour counts are product rules, not statements of law.

Read from `main` at `fc1b329` on 25 Dec 2026, by reading code only (no tests run, no database queried; that is the author's own statement and no record can verify it, so UNKNOWN). Corrected after the claim audit in PR 88.

- **Met**: the code is in the repository. **Partial**: part of the sentence is met. **Missing**: none of the required behaviour is met.
- **UNKNOWN**: no file was found, or it cannot be told from the repository. Whether any of this is deployed or applied to a live database is UNKNOWN for every point, including files under `db/pending-migrations/`.
- `db/reference-migrations-*` are reference copies from compliance-tracker. The compliance-tracker repository itself was not reviewed.

**Counts:** Met 4, Partial 12, Missing 3, status UNKNOWN 0 (total 19).

| Points | Step | Met | Partial | Missing |
|---|---|---|---|---|
| 19 to 23 | DPDP-073 | 2 | 2 | 1 |
| 24 to 28 | DPDP-074 | 1 | 3 | 1 |
| 29 to 33 | DPDP-075 | 1 | 4 | 0 |
| 34 to 37 | DPDP-076 | 0 | 3 | 1 |

## 19. Public request form

**Requirement:** From a client's published page, a person can send an access, correction, erasure, nominee or grievance request without signing in and receive a reference number that appears only in that client's register, with rate limiting, and with the reply contact deleted when the request is closed and never included in the evidence pack.

**Status:** Missing

**Evidence:**
- dpdp-app/src/lib/client-page.ts:50 serves the page; dpdp-app/src/lib/client-page.ts:16 is text about reply times, with no request form
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:317 logs a request for a signed-in member only and takes no reply contact

**Gap:** No public form and no reply contact in the register.

**Reuse:** The published page and the request register. **Smallest change:** Add a form and a server entry point that writes to the register, with a reply contact that is removed on close.

## 20. Request register

**Requirement:** The client or firm can record each request or grievance with its type and received date, see a due date no later than 90 days after receipt, and close it with an outcome.

**Status:** Met

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:317 (log), db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:350 (90 days), db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:366 (close with outcome)
- dpdp-app/src/components/ProvePanel.tsx:232 (screen); dpdp-app/src/lib/api.ts:202 (call)

**Gap:** None in the code.

**Reuse:** As is. **Smallest change:** None.

## 21. Deadline alerts

**Requirement:** Every unanswered request or grievance that is 10 days or less from its due date, or past it, e-mails the client's responsible people once a day, and one with no first reply 14 days after receipt is also flagged to them.

**Status:** Partial

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql:502 and db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql:547 to 551 (daily list: rights requests within 10 days; grievances are not read)
- supabase/functions/dpdp-monday-email/index.ts:484 (sends the list)
- dpdp-app/src/components/ProvePanel.tsx:255 (on-screen "reply date passed" note only)

**Gap:** Grievances are not alerted; no first-reply date and no 14-day e-mail flag.

**Reuse:** The daily clock list and its e-mail. **Smallest change:** Add grievances to the list, store a first-reply date, add the 14-day flag.

## 22. Breach record

**Requirement:** The client or firm can record a breach with the time it became known, people affected, what happened and the date of each report, gets a 72-hour deadline, and cannot change the record once it is closed.

**Status:** Met

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:199 (log, 72-hour deadline at line 239), db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:248 (update), db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:269 (closed record refused)
- dpdp-app/src/components/ProvePanel.tsx:188 (screen)

**Gap:** None for the steps through the product.

**Reuse:** As is. **Smallest change:** None.

## 23. Breach clock alerts

**Requirement:** While a breach is open and the first report to the Board, the detailed report to the Board or the notice to affected people is not recorded, the responsible people receive a daily alert with the hours left or overdue.

**Status:** Partial

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql:502 (daily list), db/reference-migrations-from-compliance-tracker/0606_dpdp_wo011_step4_timer.sql:530 (condition looks at the first report and the notice to people only)
- db/reference-migrations-from-compliance-tracker/0726_dpdp_breach_rule7_fields.sql:20 (the detailed-report date exists)

**Gap:** The detailed report is not part of the alert condition.

**Reuse:** The daily clock list. **Smallest change:** Include the detailed-report date in the condition.

## 24. Telling affected people

**Requirement:** For a recorded breach, the client can produce a printable notice stating the consequences, the steps taken, what the person can do and whom to contact, and can record the date and count sent only when all four are filled.

**Status:** Partial

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0726_dpdp_breach_rule7_fields.sql:27 to 30 (the four fields)
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:248 (records that people were told; does not fill the four fields)

**Gap:** No screen or function fills the four fields; no printable notice; no count sent.

**Reuse:** The breach record and its screen. **Smallest change:** Add the four inputs, a print view and the date-and-count check.

## 25. Creating consent links

**Requirement:** The client owner or an authorised firm user can create a campaign from a saved notice with separate purposes and recipients and issue each person a unique link, stored only as a hash, that is sent only after the client owner approves the wording.

**Status:** Missing

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0415_dpdp_phase1_schema.sql:81 and db/reference-migrations-from-compliance-tracker/0415_dpdp_phase1_schema.sql:101 (tables only)
- dpdp-app/src/components/TokenPages.tsx:248 (answer page)
- UNKNOWN: no file creating a campaign or issuing a link was found under db (outside db/tests), supabase or dpdp-app/src

**Gap:** The creating side is absent.

**Reuse:** Existing tables and answer page. **Smallest change:** Add create, owner approval, issue and send.

## 26. Withdrawing consent

**Requirement:** A person can withdraw any purpose with the same link used to agree, even after it expires for new answers, and the withdrawal is added as a new record.

**Status:** Met

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0752_dpdp_own_rights.sql:84 (withdraw adds a new record)
- dpdp-app/src/lib/api.ts:891 (call); dpdp-app/src/components/TokenPages.tsx:248 (same page and link)

**Gap:** Usable only once links can be issued (point 25).

**Reuse:** As is. **Smallest change:** None beyond point 25.

## 27. Children's data

**Requirement:** A data set marked as children's data with consent as its basis stays flagged until every parent or guardian link issued for that data set is answered, or an exemption is recorded with a reason.

**Status:** Partial

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:260 to 265 (counts all child campaigns of the organisation)
- db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:89 (children mark on a register line)
- db/reference-migrations-from-compliance-tracker/0725_dpdp_consent_page_purposes_guardian_withdraw.sql:19 (child campaign mark)

**Gap:** Not per data set; no required exemption reason; links cannot be issued; the product does not verify who the guardian is.

**Reuse:** The register flags. **Smallest change:** Tie a campaign to a data set and add an exemption with a reason.

## 28. Privacy notice and acknowledgement

**Requirement:** A new notice version, or a new in-scope contact, puts a notice link in the Monday e-mail, and one click on "I have read it" records the contact, version and date.

**Status:** Partial

**Evidence:**
- db/pending-migrations/0776_dpdp_policy_text.sql:34 to 57 (versioned policy text)
- db/pending-migrations/0778_dpdp_public_page.sql:30 (public page tied to a version)
- db/pending-migrations/0771_dpdp_events_without_email.sql:18 is a welcome acknowledgement, not a notice one
- UNKNOWN: no notice-read record or sending step was found

**Gap:** No sending and no acknowledgement record.

**Reuse:** Monday e-mail and versioned text. **Smallest change:** Add the link to the e-mail and an acknowledgement record.

## 29. Helper agreements

**Requirement:** Each outside helper on the register shows its agreement as none, requested or signed, and a signed one without an attached proof record is shown as such.

**Status:** Met

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:98 (three states)
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:487 (signed without proof is counted)
- dpdp-app/src/components/ProvePanel.tsx:172 (list), dpdp-app/src/components/IcpWeek.tsx:236 (edit)

**Gap:** None in the code.

**Reuse:** As is. **Smallest change:** None.

## 30. Retention to deletion

**Requirement:** When a register line's retention start date plus retention period has passed, a daily job creates exactly one deletion task with a due date and deletes no data itself.

**Status:** Partial

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:93 (retention period)
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:399 (deletion task logged by hand)
- db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:62 (a sweep of system records, not of register lines)

**Gap:** No start date and no job that creates the task.

**Reuse:** Deletion tasks. **Smallest change:** Add a start date and an idempotent daily step.

## 31. Helpers told to delete

**Requirement:** A deletion task for a register line that lists recipients cannot be closed as done until the date they were told or confirmed is recorded.

**Status:** Partial

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:95 (recipients on a line)
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:435 to 462 (close takes a date and method; no told-on date)

**Gap:** No told-on date and no block on closing.

**Reuse:** Deletion close step. **Smallest change:** Add the date and require it when recipients are listed.

## 32. Data outside India

**Requirement:** Each system and helper on the register records inside India, outside India or not sure, and the outside and not-sure lines are listed together and in the evidence pack.

**Status:** Partial

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:57 and db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:87 (a job asking the client to check)
- db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:89 to 100 (register fields; none for location in or outside India)

**Gap:** Only the check job exists.

**Reuse:** Register lines and evidence pack. **Smallest change:** Add a three-value field, a filtered list and the pack section.

## 33. Safeguards proof

**Requirement:** A dated proof record can be attached to each safeguard job (access control, passwords, backups, access logs, breach plan) with a renewal date, and the job shows as due once that date passes.

**Status:** Partial

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:50, db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:51, db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:80, db/reference-migrations-from-compliance-tracker/0602_dpdp_wo010_library_seed.sql:81 (safeguard jobs)
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:151 to 154 (proof accepts a job reference)
- dpdp-app/src/components/ProvePanel.tsx:106 (proof screen)

**Gap:** No job choice on the proof screen and no renewal date.

**Reuse:** Proof records and jobs. **Smallest change:** Add the job choice, a renewal date and the due rule.

## 34. Evidence pack

**Requirement:** The client or firm can download or print one dated file with the register, proofs, notices, consent counts, breaches, requests, deletions, jobs, weekly record and History chain check, which says when a list is cut short and contains no e-mail address or phone number.

**Status:** Partial

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:633 (pack), db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:658 (cut-short flag; lines 658 to 660 cover proofs, breaches and deletions only)
- db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:682 to 684 (weekly record stops at 200 rows with no flag), db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:685 (chain check), db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:690 (statement on contact details)
- dpdp-app/src/components/ProvePanel.tsx:52 and dpdp-app/src/components/ProvePanel.tsx:85 (screen)

**Gap:** The pack does not say when the weekly record is cut short. Whether a generated pack matches this reading is UNKNOWN (none was generated).

**Reuse:** The existing cut-short flag. **Smallest change:** Include the weekly record in the flag and totals.

## 35. Firm view of client risks

**Requirement:** The firm's client table shows for each client the open and overdue requests, open breaches, overdue deletions and helpers without a signed agreement, sorted most urgent first, for that firm's clients only.

**Status:** Missing

**Evidence:**
- db/pending-migrations/0781_dpdp_my_clients_pending_since.sql:13 line 31 (progress) and line 54 (ordered by creation date)
- dpdp-app/src/components/CaClients.tsx:177 (table)

**Gap:** None of the four risk counts and no urgency sort.

**Reuse:** The client list. **Smallest change:** Add the counts and the sort.

## 36. Firm review sign-off

**Requirement:** A named firm reviewer can sign off a client's file for a chosen period, storing an uneditable copy and hash of the evidence pack with the date and remarks in History, labelled as an internal review and not a certification.

**Status:** Partial

**Evidence:**
- db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:122 and db/reference-migrations-icp-from-compliance-tracker/0761_dpdp_icp_identify_classify.sql:178 (append-only weekly record)
- dpdp-app/src/components/IcpWeek.tsx:116 (sign-off button); db/reference-migrations-icp-from-compliance-tracker/0762_dpdp_icp_prove.sql:517 (week signed-off step)

**Gap:** No stored copy or hash of what was reviewed, no chosen period, no firm-reviewer remarks.

**Reuse:** Weekly record and pack. **Smallest change:** Store the pack and its hash at sign-off, with period and remarks.

## 37. Client exit

**Requirement:** When the client owner ends an engagement, the firm's access is removed at once, the owner can download all the client's records for 30 days, and data is deleted only after that export and period, with History kept.

**Status:** Partial

**Evidence:**
- db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:210 (start), db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:235 (export), db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:134 (deletion), db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:28 (30 days), db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:55 (History kept)
- db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:219 and db/reference-migrations-from-compliance-tracker/0724_dpdp_retention_sweep_and_offboarding.sql:245 (platform operator only)

**Gap:** No owner-run exit, no owner screen, no removal of the firm.

**Reuse:** The offboarding functions. **Smallest change:** Add an owner action that removes the firm and offers the export.

## Decisions still with the product owner

- Confirm or replace the proposed requirement sentences.
- Points 25 and 28: whose name the messages are sent under.
- Point 37: whether the firm also receives a copy before its access is removed.
