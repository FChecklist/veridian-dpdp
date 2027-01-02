# DPDP consent and DPDP email: public-safe spec (draft, 11 Dec 2026)
Status: DRAFT, phase 1 (design sign-off). Design only. Nothing in this document is built or live. Not legal advice: wording and consent basis need lawyer review.

## Scope
Two modules on one shared core:
- dpdpconsent: a consent page per person and notice version, with separate Yes and No choices for each purpose, and a withdraw choice.
- dpdpemail: email sent in the company's name, with the grievance officer and complaints email in the footer, a consent link, and a withdraw link.

## Roles
- CA firm (adviser who sets up companies).
- Company (the data fiduciary; owns its notice, officer, people and records).
- The company's people (employees, vendors, users, customers, parents of children).
- The platform acts as processor for the company.

## Shared core
- Tenant per company; every record is tenant-scoped.
- Notice profile, versioned: company name, policy text or link, grievance officer, complaints email, purposes, data items, retention, sharing.
- One person record per company, used by both modules.
- Consent records: person, purpose, answer, notice version, time. Withdrawal adds a record; history is kept.
- Suppression list checked before every send.
- Send log and daily limits. Append-only audit log.

## Key rules
- No pre-ticked choices. Yes and No are equal choices per purpose.
- Email must carry the grievance officer and complaints email, or the send is refused.
- One click to withdraw; no login needed.
- Tenants never see each other's data; tested with two tenants.
- Erasure removes personal fields and keeps a minimal audit entry.

## Acceptance tests (outline)
1. One tenant cannot read another tenant's people or records.
2. A withdrawn person receives no email and no new consent request.
3. An email without the footer is refused.
4. A changed notice creates a new version and asks again.
5. No pre-ticked choice on the consent page.
6. Erasure removes personal fields and keeps the minimal audit entry.

## Open decisions (see the private design)
Choice style; the basis for employees' data; who can see personal data; retention periods; billing; database changes; lawyer review.

## Not in this spec
Internal design, schema, costs and legal analysis are kept in the private design record, not in this public repository.
