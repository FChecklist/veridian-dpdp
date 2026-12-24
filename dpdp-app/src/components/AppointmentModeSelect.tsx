/**
 * Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-002   Date: 2026-12-24
 * Purpose: the Grievance Officer's appointment type. It starts empty: the user chooses it, nothing is pre-set (drizzle 0795).
 */
import type { CSSProperties } from "react"

export const APPOINTMENT_MODE_LABEL = "How was the officer appointed?"
export const APPOINTMENT_MODE_MISSING = "Choose how the officer was appointed"

export function AppointmentModeSelect({ value, onChange, style, required, disabled }: {
  value: string; onChange: (value: string) => void; style: CSSProperties; required?: boolean; disabled?: boolean
}) {
  return (
    <label style={{ fontSize: 13 }}>{APPOINTMENT_MODE_LABEL}
      <select style={style} value={value} required={required} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose one</option>
        <option value="board_resolution">Board resolution</option>
        <option value="office_order">Office order</option>
        <option value="outsourced">Outsourced to an outside person or firm</option>
      </select>
    </label>
  )
}
