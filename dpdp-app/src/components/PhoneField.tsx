// Project DPDP, step 11.4: the mobile number as a country code list and a number box.
import { useEffect, useState, type CSSProperties } from "react"
import { DIAL_CODES, INPUT_MAX, codeForCountry, joinPhone, openBoxes, shownCode, splitPhone, typeNumber } from "@/lib/phone"

/** The visitor's country from Cloudflare's own same-site trace page. Nothing is stored; any failure means "not known". */
async function visitorCountry(): Promise<string | null> {
  try {
    // The trace page exists only behind Cloudflare, which always serves over https; a local test server has none.
    if (window.location.protocol !== "https:") return null
    const r = await fetch("/cdn-cgi/trace", { credentials: "omit" })
    if (!r.ok) return null
    return /^loc=([A-Z]{2})$/m.exec(await r.text())?.[1] ?? null
  } catch {
    return null
  }
}

export function PhoneField({ label, value, onChange, disabled, style }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; style: CSSProperties }) {
  const [boxes, setBoxes] = useState(() => openBoxes(value))
  // A number saved without a code keeps a "No code" choice.
  const [bare] = useState(() => boxes.chosen === "")
  const [guess, setGuess] = useState<string>(() => codeForCountry(null))
  useEffect(() => {
    let cancelled = false
    void visitorCountry().then((c) => { if (!cancelled) setGuess(codeForCountry(c)) })
    return () => { cancelled = true }
  }, [])
  const code = shownCode(boxes, guess)
  const { number } = boxes
  return (
    <span style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
      <select aria-label="Country code" value={code} disabled={disabled} style={{ ...style, width: "auto", flex: "none" }}
        onChange={(e) => { setBoxes({ chosen: e.target.value, number }); if (number.trim()) onChange(joinPhone(e.target.value, number)) }}>
        {(bare || code === "") && <option value="">{bare ? "No code" : "As typed"}</option>}
        {DIAL_CODES.map(([country, dial]) => <option key={country} value={dial}>{country} +{dial}</option>)}
      </select>
      <input type="tel" inputMode="tel" aria-label={label} placeholder={label} maxLength={INPUT_MAX} value={number} disabled={disabled} autoComplete="off"
        style={{ ...style, flex: 1, minWidth: 0 }}
        onChange={(e) => { const next = typeNumber(boxes, guess, e.target.value); setBoxes(next.boxes); onChange(next.line) }}
        // A number pasted with its own code moves that code into the list, so the two never disagree.
        onBlur={() => { const s = splitPhone(number); if (number.startsWith("+") && s.code) setBoxes({ chosen: s.code, number: s.number }) }} />
    </span>
  )
}
