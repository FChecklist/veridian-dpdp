// Project DPDP, DP-19 (31 Dec 2026): read clients pasted from a sheet, one per line: name, owner e-mail, owner name (optional).
// Plain function, no network: the screen shows every row, good or bad, before anything is added.

import { PRICES } from "./price-config.mjs"

export type ImportRow = { line: number; name: string; ownerEmail: string; ownerName: string; problem: string | null }

export const IMPORT_MAX = 100

/** Splits one line on tabs (a paste from a sheet), else on commas or semicolons; quoted cells may hold the separator. */
function cells(line: string): string[] {
  if (line.includes("\t")) return split(line, "\t")
  // A semicolon sheet may have a comma inside a name, so the separator that puts the address in the second cell wins.
  // Not when the first cell already holds an address: that is a comma sheet with two addresses in one cell, which is refused.
  const semi = split(line, ";")
  const isSemi = (semi[1] ?? "").includes("@") && !semi[0].split(",").some((v) => EMAIL.test(v.trim()))
  return isSemi || !line.includes(",") ? semi : split(line, ",")
}

function split(line: string, sep: string): string[] {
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

/** The firm's own account, as dpdp_my_account reports it. `cap` is a number until the firm pays monthly or yearly (drizzle/0755), then null. */
export type FirmClients = { used: number; cap: number | null }

/**
 * What the firm is told before adding many clients. Prices come from the price file and are not set here. Clients are never billed.
 * The free 30 days and the trial pack hold at most 10 clients, so no client is counted as "above the included 20" for such a firm.
 * `firm` is null when the account could not be read: then both rules are stated and nothing is counted.
 */
export function billedNote(firm: FirmClients | null, adding: number): string {
  const rupees = `₹${(PRICES.firmExtraClientYearlyPaise / 100).toLocaleString("en-IN")}`
  const included = PRICES.firmIncludedClients
  const yearly = `The yearly plan includes ${included} clients. Each client above that is billed to your firm at ${rupees} a year; your clients are never billed.`
  if (!firm) return `The free 30 days and the trial pack cover up to ${PRICES.packMaxClients} clients. ${yearly}`
  const total = firm.used + adding
  if (firm.cap !== null) {
    const trial = `Your firm is not on the yearly plan yet: the free 30 days and the trial pack cover up to ${firm.cap} clients.`
    const tooMany = adding > 0 && total > firm.cap ? ` With these you would have ${total}, so the ones above ${firm.cap} will not be added.` : ""
    return `${trial}${tooMany} ${yearly}`
  }
  const over = Math.max(total - included, 0)
  return over > 0 && adding > 0 ? `${yearly} With these, your firm has ${total} clients, ${over} above the ${included}.` : yearly
}
