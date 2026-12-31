// Project DPDP, step 11.4: the mobile number as a country code list and a number box.
import { useEffect, useState, type CSSProperties } from "react"
import { DIAL_CODES, NUMBER_MAX, codeForCountry, joinPhone, splitPhone } from "@/lib/phone"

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
  const saved = splitPhone(value)
  const [chosen, setChosen] = useState<string | null>(saved.code)
  const [number, setNumber] = useState(saved.number)
  const [guess, setGuess] = useState<string>(() => codeForCountry(null))
  useEffect(() => {
    let cancelled = false
    void visitorCountry().then((c) => { if (!cancelled) setGuess(codeForCountry(c)) })
    return () => { cancelled = true }
  }, [])
  const code = chosen ?? guess
  return (
    <span style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
      <select aria-label="Country code" value={code} disabled={disabled} style={{ ...style, width: "auto", flex: "none" }}
        onChange={(e) => { setChosen(e.target.value); if (number.trim()) onChange(joinPhone(e.target.value, number)) }}>
        {DIAL_CODES.map(([country, dial]) => <option key={country} value={dial}>{country} +{dial}</option>)}
      </select>
      <input type="tel" inputMode="tel" aria-label={label} placeholder={label} maxLength={NUMBER_MAX} value={number} disabled={disabled} autoComplete="off"
        style={{ ...style, flex: 1, minWidth: 0 }}
        onChange={(e) => { setNumber(e.target.value); onChange(joinPhone(code, e.target.value)) }} />
    </span>
  )
}
