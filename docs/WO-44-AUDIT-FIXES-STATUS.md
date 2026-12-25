# WO-44: DPDP audit fixes - status on 24 Dec 2026

Checked against `main` at `4b1f1ed`, mail rows re-checked at `fc1b329`. **This PR changes no product code and no version.**

## Blocked: AUD-DPD-01, 02, 03, 05
The audit report that defines these items was not found in this repository (any branch), nor by a Google Drive or Gmail search. Nothing was guessed.
**Needed:** the report, committed here or pasted into the session.

## Mail items: already in place in this repository
| Asked | Found on `main` |
|---|---|
| Rs to ₹ in three mail templates | No mail template under `supabase/functions` writes "Rs". `_shared/billing-mail.ts` `rupees()` writes ₹. |
| १३९ on eight mail senders | All eight are now in this repo and each calls `resendPayload` or `withMark139*` (`dpdp-auth-send-email` arrived with PR 83). |
| One contact address | Defined: `dpdp@veridian-aios.com` (owner approved 29 Sep 2026, `dpdp-app/data/veridian-facts.yaml`). `facts.test.ts` pins it. |

If the report names other files (for example a deployed copy, or `compliance-tracker`), these rows do not cover them.

## Seen, not changed
- `db/reference-migrations-from-compliance-tracker/` builds history and notice text with "Rs" (for example 0755, "Payment confirmed: Rs ..."). These are SQL reference copies, not mail templates.
- Branch `claude/jolly-knuth-4g6aoh` writes "Rs" on app screens. It is not on `main`.

## Tests
- After merging `main` at `fc1b329`, locally, without the `compliance-tracker` fixtures: typecheck and lint pass; `bun test` 1440 pass, 10 fail, 8 errors. Not all failures were opened.
- This PR is docs only, so the `dpdp-app` CI job does not run on it.
