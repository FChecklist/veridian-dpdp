// Project: DPDP (P07). Version: 0.5.0 (no bump). Change ID: CHG-DPDP-20261225-003. Date: 2026-12-25.
// Purpose: the one sentence a payer reads when Razorpay's window has finished and we cannot say the payment went through.
// Why one sentence: the payer may already have been charged, so we never say "nothing was charged" and never invite a second payment.
// supabase/functions/dpdp-pay/logic.ts holds the same words for the server; a test keeps the two identical.
export const PAYMENT_UNCONFIRMED = "Your payment could not be confirmed. Please do not pay again. If money was taken and your account does not show it, write to dpdp@veridian-aios.com."
