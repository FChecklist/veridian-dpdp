# Payments: how this product takes money
Status: design note (18 Dec 2026). No code in this repo changes because of this file. Source of truth: https://github.com/FChecklist/ops-register/blob/master/portfolio/PAYMENT-ARCHITECTURE.md

## Rule (every product, same flow)
Site or product -> the brand's own console -> MoneyPenny credits (internal) -> IT Services by Rajat Agarwal (internal) -> Razorpay. The payer sees only Razorpay. No GST is charged: never add GST lines, GSTIN fields or "tax invoice" wording.

## This product
- Brand console: console.veridian-aios.com (target; host does not exist yet)
- Today: pays directly to IT Services with a direct Razorpay fallback (supabase/functions/dpdp-pay), to be replaced in Phase 2.
- This product must never take a payment by itself or call Razorpay directly once its console is live.

## Rules for any payment code
Confirm only on a signed server-to-server message (never on the browser returning); repeated messages must not credit twice; show "paid" only after the ledger confirms; a refund reverses credits in the same step; secrets by NAME only, never in the repo; every payment change is audit-gated (two independent audits on the exact head) and real-money tests are run by the owner (Phase 2).

## Not in scope
P13 (Sumeet Vastu) has no payment link. Tic-tac-toe, snakes-and-ladders and luck-by-chance are not to be used.
