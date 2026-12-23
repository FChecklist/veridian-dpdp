// Project: VERIDIAN DPDP (P07, UX row D1)   Version: 0.3.0   Change ID: OD-10   Date: 2026-12-23
// Purpose: a dropdown of the usual answer(s) plus "Other (write it)", for a record field that used to be a typed box.
//
// How it works, in plain words:
// - The person picks the usual answer, or picks "Other (write it)" and a box opens for their own words.
// - What is saved is still one line of text, exactly the words chosen or written, so the stored record keeps the same shape as before.
// - A record saved earlier with other words opens on "Other (write it)" with those words already in the box, so nothing is lost or changed.
// - Each control is at least 44 px tall (the owner's finger rule R5), and has its own accessible name so the guide and tests can find it.
import { useState, type CSSProperties } from "react"
import { OTHER, OTHER_LABEL, choiceOf, storedText } from "@/lib/usual-answers"

export function ChoiceOrText({ label, ownLabel, value, onChange, usual, maxLength, style }: {
  /** The field's name, as the old typed box was named (kept, so the guide still points at it). */
  label: string
  /** The name of the "own words" box. It must not repeat `label`, so each control has its own name. */
  ownLabel: string
  value: string
  onChange: (stored: string) => void
  usual: readonly string[]
  maxLength: number
  style: CSSProperties
}) {
  // Remember that "Other" was picked even while its box is still empty (an empty value alone would read as "nothing chosen").
  const [otherPicked, setOtherPicked] = useState(() => choiceOf(value, usual) === OTHER)
  const choice = otherPicked ? OTHER : choiceOf(value, usual)
  const tall = { ...style, minHeight: 44 }
  return (
    <div>
      <label>{label}<br />
        <select style={tall} aria-label={label} value={choice} onChange={(e) => {
          const c = e.target.value
          setOtherPicked(c === OTHER)
          // Moving to "Other" keeps words the person already wrote; moving to a usual answer stores that answer's own words.
          onChange(c === OTHER ? (choiceOf(value, usual) === OTHER ? value : "") : storedText(c, ""))
        }}>
          <option value="">Choose…</option>
          {usual.map((u) => <option key={u} value={u}>{u}</option>)}
          <option value={OTHER}>{OTHER_LABEL}</option>
        </select>
      </label>
      {choice === OTHER && (
        <label style={{ display: "block", marginTop: 4 }}>In your own words<br />
          <input style={tall} aria-label={ownLabel} value={value} maxLength={maxLength} onChange={(e) => onChange(storedText(OTHER, e.target.value))} />
        </label>
      )}
    </div>
  )
}
