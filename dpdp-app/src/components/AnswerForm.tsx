import { useState } from "react"
import type { AnswerInput, AnswerItem } from "@/lib/answers"

// The one answer form, used by the signed-in page and by the e-mail answer link: a radio choice, a checkbox per line, Submit.
export function AnswerForm({ items, onSubmit }: { items: AnswerItem[]; onSubmit: (answers: AnswerInput[]) => Promise<void> }) {
  const answered = items.some((i) => i.holds !== null)
  const [mode, setMode] = useState<"some" | "none" | null>(() => (!answered ? null : items.some((i) => i.holds) ? "some" : "none"))
  const [held, setHeld] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((i) => [i.id, i.holds === true])))
  const [where, setWhere] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.whereText ?? ""])))
  const [busy, setBusy] = useState(false)
  const ready = mode === "none" || (mode === "some" && items.some((i) => held[i.id]))

  async function submit() {
    setBusy(true)
    try {
      await onSubmit(items.map((i) => {
        const holds = mode === "some" && held[i.id]
        return { itemId: i.id, holds, ...(holds && where[i.id].trim() ? { where: where[i.id].trim() } : {}) }
      }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit() }} style={{ textAlign: "left" }}>
      <fieldset style={{ border: 0, padding: 0, margin: "0 0 10px" }}>
        <legend style={{ fontWeight: 700, fontSize: 14.5 }}>Do you hold any of these?</legend>
        <label style={{ display: "block", fontSize: 14 }}><input type="radio" name="answer-mode" checked={mode === "some"} onChange={() => setMode("some")} /> I hold some of these</label>
        <label style={{ display: "block", fontSize: 14 }}><input type="radio" name="answer-mode" checked={mode === "none"} onChange={() => setMode("none")} /> I hold none of these</label>
      </fieldset>
      {mode !== "none" && (
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 10px" }}>
          {items.map((i) => (
            <li key={i.id} style={{ marginBottom: 6 }}>
              <label style={{ fontSize: 14 }}><input type="checkbox" checked={held[i.id] ?? false} onChange={(e) => { setHeld({ ...held, [i.id]: e.target.checked }); if (e.target.checked) setMode("some") }} /> {i.name}</label>
              {held[i.id] && (
                <input aria-label={`Where you keep ${i.name}`} placeholder="Where you keep it (optional)" maxLength={160} value={where[i.id] ?? ""} onChange={(e) => setWhere({ ...where, [i.id]: e.target.value })}
                  style={{ display: "block", width: "100%", fontSize: 14, padding: "6px 8px", border: "1px solid var(--dpdp-line)", borderRadius: 8, marginTop: 4 }} />
              )}
            </li>
          ))}
        </ul>
      )}
      <button type="submit" disabled={!ready || busy} className="font-bold text-white rounded-lg" style={{ background: "var(--dpdp-v)", fontSize: 14.5, padding: "10px 18px", opacity: !ready || busy ? 0.6 : 1 }}>Submit</button>
    </form>
  )
}
