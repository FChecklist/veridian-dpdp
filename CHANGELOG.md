# Changelog

Veridian DPDP. Newest first. Dates are in IST (Indian Standard Time).

Every deployed change needs a new version here, in `dpdp-app/public/version.json` and in the Version section of `KNOWLEDGE-MAP.md`, all in the same pull request.

## 0.3.0 - not released yet (MINOR) - BRD batch 1

- Not deployed, not released. Details, file references and what is not done: dpdp-app/CHANGELOG.md, 0.3.0 entry.
- Four BRD items in the database and app code: consent-link token stored as a hash, Grievance Officer designation, 30-day internal target for grievances, and a proposal to move the Monday digest to 09:00 IST (`db/pending-migrations/0767`, marked DO NOT APPLY).
- Version pins moved to 0.3.0 in package.json, public/version.json, the health route, the footer on every served page and KNOWLEDGE-MAP.md.

## 0.2.10 - 17 Dec 2026 (PATCH)

- Version bump for the current head of main (59c3fa9). Details: dpdp-app/CHANGELOG.md, 0.2.10 entry. Wording and guard changes only; payments stay off.

## 0.1.0 - 3 Nov 2026 (baseline)

- Starting point of this repository's version history. Nothing new was built for this version; it describes the code as it stands.
- 3 Nov 2026, 11:01 IST: the repository was created as a code-only copy (no history) of compliance-tracker commit `7ff2f835d78e`. It holds the website app (`dpdp-app/`), the ten `dpdp-*` Edge Functions, the inbound-mail worker, scripts, workflows and reference docs.
- 14 Nov 2026, 18:08 IST: a knowledge map was added (documentation only, no change to behaviour).
- The deploy, smoke and site-health workflows are manual only. The live site still deploys from compliance-tracker until the owner approves the switch-over.
- The earlier history of this code is in compliance-tracker, not here.
- Version tracking files (this changelog and `dpdp-app/public/version.json`) were added to this baseline. Documentation and metadata only; no code or payment change.
- Note: `dpdp-app/package.json` still says `0.0.1` (the untouched starter value) and was left alone. This changelog and `version.json` are the product version; the inbound-mail worker's own `package.json` says `0.1.0`.
