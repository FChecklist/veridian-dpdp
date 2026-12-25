import { useState } from "react"
import { EARNINGS_DISCLAIMER, earningsExample, firmPlan, formatRupees, yearlyTotalPaise } from "@/lib/billing-state"
import type { PlanWirePayload } from "@/lib/rpc-types"

// The firm's small earnings calculator: clients x what you charge each per month, minus what the firm itself pays for that many clients (the
// Professional plan's price plus its price for each client beyond the included ones). The prices come from the plans table (dpdp_public_plans)
// through `plans`; nothing is typed in here. Labelled as an example, never a promise.
export function EarningsCalculator({ plans }: { plans: PlanWirePayload[] }) {
  const [clients, setClients] = useState(20)
  const [fee, setFee] = useState(500)
  const plan = firmPlan(plans)
  const cost = plan ? yearlyTotalPaise({ yearlyPaise: plan.yearlyPaise ?? 0, includedClients: plan.includedClients, extraClientYearlyPaise: plan.extraClientYearlyPaise ?? 0 }, clients) : 0
  // The fee is by the month and the plan by the year, so both are shown for a year.
  const e = earningsExample(clients, fee * 12, cost)
  const field = { display: "block", width: "100%", marginTop: 3, padding: "6px 8px", borderRadius: 8, border: "1px solid var(--dpdp-line)", fontSize: 14, background: "#fff", color: "var(--dpdp-ink)" } as const
  return (
    <div style={{ border: "1px solid var(--dpdp-line)", borderRadius: 12, padding: "12px 14px", textAlign: "left" }}>
      <b style={{ color: "var(--dpdp-ink)", fontSize: 14 }}>What could this earn your firm?</b>
      <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
        <label style={{ flex: 1, fontSize: 13 }}>Clients
          <input style={field} type="number" min={0} max={1000} inputMode="numeric" value={clients} onChange={(ev) => setClients(Number(ev.target.value))} />
        </label>
        <label style={{ flex: 1, fontSize: 13 }}>You charge each, a month (₹)
          <input style={field} type="number" min={0} inputMode="numeric" value={fee} onChange={(ev) => setFee(Number(ev.target.value))} />
        </label>
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 13.5, color: "var(--dpdp-ink2)" }} aria-live="polite">
        {e.clients} clients × {formatRupees(fee * 100)} a month = {formatRupees(e.monthlyIncomeRupees * 100)} a year
        {plan ? <>, less what the {plan.name} plan costs you for {e.clients} clients, {formatRupees(cost)}</> : <>, less your plan</>}
        {" "}= <b>{formatRupees(Math.round(e.netRupees * 100))}</b> a year.
      </p>
      <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--dpdp-ink3)" }}>{EARNINGS_DISCLAIMER} The plan price is for a year, the whole amount (GST is not charged).</p>
    </div>
  )
}
