# WO-44: DPDP audit fixes - status on 24 Dec 2026

Checked against `main` at `4b1f1ed`. **No product code changed. Version stays 0.5.0.**

## Blocked: AUD-DPD-01, 02, 03, 05
The audit report that defines these items was not found in this repository (any branch), nor by a Google Drive or Gmail search. Nothing was guessed.
**Needed:** the report, committed here or pasted into the session.

## Mail items: already in place in this repository
| Asked | Found on `main` |
|---|---|
| Rs to ₹ in three mail templates | No mail template under `supabase/functions` writes "Rs". `_shared/billing-mail.ts` `rupees()` writes ₹. |
| १३९ on eight mail senders | Seven senders are in this repo and each calls `resendPayload` or `withMark139*`. The eighth, `dpdp-auth-send-email`, lives in `compliance-tracker`; CI copies it in and `mark139-mail.test.ts` checks it. |
| One contact address | Defined: `dpdp@veridian-aios.com` (owner approved 29 Sep 2026, `dpdp-app/data/veridian-facts.yaml`). `facts.test.ts` pins it. |

If the report names other files (for example a deployed copy, or `compliance-tracker`), these rows do not cover them.

## Seen, not changed
- `db/reference-migrations-from-compliance-tracker/` builds history and notice text with "Rs" (for example 0755, "Payment confirmed: Rs ..."). These are SQL reference copies, not mail templates.
- Branch `claude/jolly-knuth-4g6aoh` writes "Rs" on app screens. It is not on `main`.

## Tests
- `main` CI (`dpdp-app`) at `4b1f1ed`: success. https://github.com/FChecklist/veridian-dpdp/actions/runs/51589166510
- Local, without the `compliance-tracker` fixtures: typecheck and lint pass; `bun test src` 1364 pass, 10 fail, 6 errors. The failures looked at are missing fixture files; not all were opened.
