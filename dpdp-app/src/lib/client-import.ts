// Project DPDP, DP-19 (31 Dec 2026): read clients pasted from a sheet, one per line: name, owner e-mail, owner name (optional).
// Plain function, no network: the screen shows every row, good or bad, before anything is added.

import { PRICES } from "./price-config.mjs"

export type ImportRow = { line: number; name: string; ownerEmail: string; ownerName: string; problem: string | null }

export const IMPORT_MAX = 100

/** Splits one line on tabs (a paste from a sheet), else on commas or semicolons; quoted cells may hold the separator. */
function cells(line: string): string[] {
  const sep = line.includes("\t") ? "\t" : line.includes(",") ? "," : ";"
  const out: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cell += '"'; i++ } else quoted = !quoted
    } else if (c === sep && !quoted) { out.push(cell); cell = "" } else cell += c
  }
  out.push(cell)
  return out.map((v) => v.trim())
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** `existing` holds the client names the firm already has, so the same client is not added twice. */
export function parseClientSheet(text: string, existing: string[] = []): ImportRow[] {
  const seen = new Set(existing.map((n) => n.trim().toLowerCase()))
  const rows: ImportRow[] = []
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return
    const [name = "", ownerEmail = "", ownerName = ""] = cells(raw)
    // A heading row has no address in the second cell and says "email" there.
    if (rows.length === 0 && !ownerEmail.includes("@") && /e-?mail/i.test(ownerEmail)) return
    const key = name.toLowerCase()
    const problem = !name ? "No client name" : !EMAIL.test(ownerEmail) ? "The owner’s email is missing or wrong" : seen.has(key) ? "Already in your list" : rows.filter((r) => !r.problem).length >= IMPORT_MAX ? `Only ${IMPORT_MAX} at a time` : null
    if (!problem) seen.add(key)
    rows.push({ line: i + 1, name, ownerEmail, ownerName: ownerName.slice(0, 120), problem })
  })
  return rows
}

/** What the firm is told before adding many clients: the price itself comes from the price file and is not set here. Clients are never billed. */
export function billedNote(existing: number, adding: number): string {
  const rupees = `₹${(PRICES.firmExtraClientYearlyPaise / 100).toLocaleString("en-IN")}`
  const over = Math.max(existing + adding - PRICES.firmIncludedClients, 0)
  const base = `Your firm’s yearly plan includes ${PRICES.firmIncludedClients} clients. Each client above that is billed to your firm at ${rupees} a year; your clients are never billed.`
  return over > 0 && adding > 0 ? `${base} With these, your list has ${existing + adding} clients, ${over} above the ${PRICES.firmIncludedClients}.` : base
}
