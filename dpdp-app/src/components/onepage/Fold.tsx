// Project DPDP, DP-15 (2 Jan 2027): the reading panels (summary, records, history) sit folded under one line, so the jobs are not buried.
import { useState, type ReactNode } from "react"

const KEY = "dpdp.more"
/** Addresses that point inside the fold (the audit log one is sent by e-mail): they open it. */
const INSIDE = ["#audit-log", "#my-history"]

export function Fold({ title, children }: { title: string; children: ReactNode }) {
  // Folded by default; the person's last choice is remembered on this device only.
  const [open, setOpen] = useState(() => {
    if (INSIDE.includes(window.location.hash)) return true
    try { return window.localStorage.getItem(KEY) === "open" } catch { return false }
  })
  return (
    <details open={open}>
      <summary
        // Handled on the click, not on "toggle", so that only the person's own choice is remembered.
        onClick={(e) => {
          e.preventDefault()
          setOpen(!open)
          try { window.localStorage.setItem(KEY, open ? "closed" : "open") } catch { /* private window: not remembered */ }
        }}
        className="max-w-[1240px] mx-auto px-5 py-3 cursor-pointer font-semibold"
        style={{ fontSize: 15, color: "var(--dpdp-v)" }}
      >
        {title}
      </summary>
      {children}
    </details>
  )
}
