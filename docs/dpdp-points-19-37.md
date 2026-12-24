# DPDP points 19 to 37: requests, breaches, consent, retention, proof, oversight and exit

These are new product requirements that continue from points 1 to 18. They are not a transcript of an earlier list, and the day counts and hour counts in them are product rules, not statements of law.

State was read from the main branch at commit 4b1f1ed on 24 Dec 2026. YES means the code is in the repository; it does not mean it is deployed or applied to a live database. PARTIAL means part of the sentence is met. MISSING means none of it is met.

Counts: YES 5, PARTIAL 11, MISSING 3 (total 19).

## Requests from people

| No | Point | Requirement | State | Gap |
|---|---|---|---|---|
| 19 | Public request form | From a client's published page, a person can send an access, correction, erasure, nominee or grievance request without signing in and receive a reference number that appears only in that client's register, with rate limiting, and with the reply contact deleted when the request is closed and never included in the evidence pack. | MISSING | The public page has no form; the register holds no reply contact. |
| 20 | Request register | The client or firm can record each request or grievance with its type and received date, see a due date no later than 90 days after receipt, and close it with an outcome. | YES | |
| 21 | Deadline alerts | Every unanswered request or grievance that is 10 days or less from its due date, or past it, e-mails the client's responsible people once a day, and one with no first reply 14 days after receipt is also flagged to them. | PARTIAL | The daily alert covers rights requests only, not grievances; there is no first-reply date or 14-day flag, although the public page text states a 14-day reply. |

## Breaches

| No | Point | Requirement | State | Gap |
|---|---|---|---|---|
| 22 | Breach record | The client or firm can record a breach with the time it became known, people affected, what happened and the date of each report, gets a 72-hour deadline, and cannot change the record once it is closed. | YES | |
| 23 | Breach clock alerts | While a breach is open and the first report to the Board, the detailed report to the Board or the notice to affected people is not recorded, the responsible people receive a daily alert with the hours left or overdue. | PARTIAL | Alerts stop once the first report and the notice to people are recorded, even if the detailed report is not. |
| 24 | Telling affected people | For a recorded breach, the client can produce a printable notice stating the consequences, the steps taken, what the person can do and whom to contact, and can record the date and count sent only when all four are filled. | PARTIAL | The database has the four fields but no screen or function fills them; only the date people were told is recorded. |

## Consent and notice

| No | Point | Requirement | State | Gap |
|---|---|---|---|---|
| 25 | Creating consent links | The client owner or an authorised firm user can create a campaign from a saved notice with separate purposes and recipients and issue each person a unique link, stored only as a hash, that is sent only after the client owner approves the wording. | MISSING | Tables and the answer page exist; nothing creates a campaign or a link. The hash change is in an unapplied migration. |
| 26 | Withdrawing consent | A person can withdraw any purpose with the same link used to agree, even after it expires for new answers, and the withdrawal is added as a new record. | YES | Links cannot yet be issued from the product (point 25). |
| 27 | Children's data | A data set marked as children's data with consent as its basis stays flagged until every parent or guardian link issued for that data set is answered, or an exemption is recorded with a reason. | PARTIAL | The check covers all child links of the organisation, not one data set; no links can be issued; no exemption reason is required; the guardian's identity is as stated and not verified by the product. |
| 28 | Privacy notice and acknowledgement | A new notice version, or a new in-scope contact, puts a notice link in the Monday e-mail, and one click on "I have read it" records the contact, version and date. | PARTIAL | Versioned policy text and the public page exist (unapplied migrations); no sending or acknowledgement record. |

## Helpers, retention and safeguards

| No | Point | Requirement | State | Gap |
|---|---|---|---|---|
| 29 | Helper agreements | Each outside helper on the register shows its agreement as none, requested or signed, and a signed one without an attached proof record is shown as such. | YES | |
| 30 | Retention to deletion | When a register line's retention start date plus retention period has passed, a daily job creates exactly one deletion task with a due date and deletes no data itself. | PARTIAL | A retention period and manual deletion tasks exist; no start date and no job. |
| 31 | Helpers told to delete | A deletion task for a register line that lists recipients cannot be closed as done until the date they were told or confirmed is recorded. | PARTIAL | Deletion tasks close with date and method; there is no told-on date. |
| 32 | Data outside India | Each system and helper on the register records inside India, outside India or not sure, and the outside and not-sure lines are listed together and in the evidence pack. | PARTIAL | Only a yes or no declaration job exists. |
| 33 | Safeguards proof | A dated proof record can be attached to each safeguard job (access control, passwords, backups, access logs, breach plan) with a renewal date, and the job shows as due once that date passes. | PARTIAL | Jobs exist and the evidence function accepts a job reference; the screen does not attach proof to a job and there is no renewal date. |

## Proof, firm oversight and exit

| No | Point | Requirement | State | Gap |
|---|---|---|---|---|
| 34 | Evidence pack | The client or firm can download or print one dated file with the register, proofs, notices, consent counts, breaches, requests, deletions, jobs, weekly record and History chain check, which says when a list is cut short and contains no e-mail address or phone number. | YES | |
| 35 | Firm view of client risks | The firm's client table shows for each client the open and overdue requests, open breaches, overdue deletions and helpers without a signed agreement, sorted most urgent first, for that firm's clients only. | MISSING | The table shows step progress and age only. |
| 36 | Firm review sign-off | A named firm reviewer can sign off a client's file for a chosen period, storing an uneditable copy and hash of the evidence pack with the date and remarks in History, labelled as an internal review and not a certification. | PARTIAL | Manager and partner sign jobs and a weekly sign-off exist; no stored copy of what was reviewed. |
| 37 | Client exit | When the client owner ends an engagement, the firm's access is removed at once, the owner can download all the client's records for 30 days, and data is deleted only after that export and period, with History kept. | PARTIAL | Export and deletion exist for the platform operator only; no owner screen and no removal of a firm. |

## Decisions still with the product owner

- Point 25 and 28: whose name the messages are sent under.
- Point 37: whether the firm also receives a copy before its access is removed.
