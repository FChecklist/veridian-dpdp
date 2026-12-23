# Changelog

Veridian DPDP. Newest first. Dates are in IST (Indian Standard Time).

Every deployed change needs a new version here, in `dpdp-app/public/version.json` and in the Version section of `KNOWLEDGE-MAP.md`, all in the same pull request.

## 0.3.0 - 23 Dec 2026 (MINOR, not deployed)

- Owner UX decision OD-10, option A: "Where it is kept", "Who looks after it?" and "Where the original is kept" are a dropdown of the usual answer plus "Other (write it)"; the stored text keeps the same shape. Five other fields stay typed pending an owner decision. Details: dpdp-app/CHANGELOG.md, 0.3.0 entry. No migration; payments stay off.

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
