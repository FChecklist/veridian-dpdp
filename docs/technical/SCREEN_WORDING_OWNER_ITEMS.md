# Screen wording: owner items (consent and data-request screens, P07)

Status 13 Dec 2026. The screens in dpdp-app/src/lib/console-screens.ts and dpdp-app/src/components/ConsentScreen.tsx and DataRequestScreen.tsx are NOT mounted and OFF. Every visible word is a placeholder key shown as [[key]]. No wording was written by the builder. Each key below needs owner-approved text before the screens are switched on.

Rule: the owner approves the words. Legal text (privacy, terms, notice, consent wording that carries legal effect) is owner only and is not drafted here.

## Consent screen
| Key | Where it shows | Owner text needed |
|---|---|---|
| consent.title | heading | Title of the consent screen |
| consent.purpose.label | purpose field | Label for the purpose (the purposes list is an owner decision) |
| consent.granted.label | yes/no choice | Wording of the choice; must be an act by the person (not pre-ticked) |
| consent.child.label | child flag | Question: is the person a child? |
| consent.guardian.label | guardian flag | Question: has a guardian given consent? |
| consent.submit | button | Button label |
| consent.saved | success | Message after a valid consent is recorded |
| consent.error.pre_ticked_refused | error | Shown when a default was ticked |
| consent.error.pre_ticked_flag_missing | error | Shown when the form did not say whether a default was ticked |
| consent.error.purpose_invalid | error | Purpose empty, too long or with hidden characters |
| consent.error.granted_not_boolean | error | Choice not recorded |
| consent.error.given_at_invalid | error | Time of consent not recorded |
| consent.error.given_at_in_future | error | Time of consent is in the future |
| consent.error.notice_version_invalid | error | Notice version missing (needs the notice module) |
| consent.error.child_flag_not_boolean | error | Child answer missing |
| consent.error.guardian_flag_not_boolean | error | Guardian answer missing |
| consent.error.guardian_consent_missing | error | A child's consent needs a guardian's consent |
| consent.error.clock_invalid | error | The clock is not valid (system error) |

## Data-request screen
| Key | Where it shows | Owner text needed |
|---|---|---|
| request.title | heading | Title of the request screen |
| request.kind.label | kind choice | Label for the kind of request |
| request.kind.access | kind | Name of the request kind "access" (the list of kinds is an owner decision) |
| request.kind.correction | kind | Name of the request kind "correction" |
| request.kind.erasure | kind | Name of the request kind "erasure" |
| request.kind.grievance | kind | Name of the request kind "grievance" |
| request.address.label | address field | Label for the address |
| request.details.label | details field | Label for the details (optional text) |
| request.submit | button | Button label |
| request.saved | success | Message after a valid request is recorded |
| request.error.not_signed_in_as_requester | error | Sign in as the same address first |
| request.error.address_invalid | error | Address is not valid |
| request.error.kind_invalid | error | Kind is not on the list |
| request.error.details_invalid | error | Details too long or with hidden characters |

## Owner decisions behind these keys (not wording)
- The list of request kinds (currently access, correction, erasure, grievance; the code uses this list).
- The purposes a person can consent to.
- The response deadline for a request (not set in code).
- Whether a child's consent flow applies to the product at all.

## Other owner items (13 Dec 2026)
| Step | Owner item | What the owner needs to do |
|---|---|---|
| 95 | Support steps for the first customer: the steps file exists (ops-register projects/P07/SUPPORT-STEPS.md). Step 95 stays NO until the owner approves the wording. | Read SUPPORT-STEPS.md and approve or change the wording. |
| 70 | A personal Gmail address was committed in tracked files. Update 28 Dec 2026: it is no longer in workers/dpdp-inbound-mail/wrangler.toml or its README (FALLBACK_FORWARD_TO is now a secret); older migration and docs may still hold it. Accepted for now (plan section 26). | Name a ROLE address (for example support or privacy at the domain) to replace it. The builder then replaces it in one PR. |

## Step 82 (major audit findings) owner items (13 Dec 2026)
- Item 1 (closed for these two files: the address is no longer in them). Earlier question: "Do you accept in writing that the personal Gmail address in workers/dpdp-inbound-mail/wrangler.toml (FALLBACK_FORWARD_TO) and workers/dpdp-inbound-mail/README.md stays as a known exception until a role address replaces it? Reply YES or NO." If YES, the item counts as accepted; step 70 is still NO until the replacement is made.
- Item 4. The Next.js-host public-surface test was removed because its host file is not in this repo. Choose: restore that host file in its own repo, or accept the removal in writing (reply RESTORE or ACCEPT).

## Owner decision D3: where the registered-recipients list comes from (13 Dec 2026)
The sign-in link is sent only to a registered address. The live wiring needs that list and it is NOT built. Options:
- (a) A table row in verdian-ai (for example a table of registered sign-in addresses), read-only by the store's role. Recommendation: this one. It can be changed without a deploy, and the owner can see it in the database.
- (b) An environment list of addresses in the Pages dashboard. Simple, but a list of personal addresses in dashboard settings is harder to audit and change.
- (c) One fixed address. Only suitable for a single-owner test, not for customers.
Owner to reply with a, b or c. Until then the wiring stays off and no address is guessed.
Also owner: set DPDP_SIGNIN_WORDING_APPROVED = "1" only after the sign-in mail wording is approved (keep it unset until then).
