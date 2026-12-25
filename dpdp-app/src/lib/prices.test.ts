/// <reference types="bun-types" />
// Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-010
// Purpose: a price is written in one place only. This fails when a price is typed into code or a page, when the generated
// files are behind data/prices.json, or when that file disagrees with the first values the database is given.
import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import prices from "../../data/prices.json"
import { PRICES } from "./price-config.mjs"

const APP = join(import.meta.dir, "..", "..")
const REPO = join(APP, "..")
const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n")

// The amounts as they are written: rupees with or without commas, and paise with or without the digit separator.
const amounts = [prices.firmYearlyPaise, prices.firmExtraClientYearlyPaise, prices.packPricePaise, prices.organisationMonthlyPaise,
  prices.organisationMonthlyPaise * prices.organisationYearlyMonths, 99_900, 599_400]
const PRICE = new RegExp(
  amounts.flatMap((p) => [`(?:₹|Rs\\.? ?)\\s?${(p / 100).toLocaleString("en-IN")}(?![0-9,])`, `(?<![0-9_])${String(p).replace(/\B(?=(\d{3})+$)/g, "_?")}(?![0-9_])`]).join("|") + "|(?:₹|Rs ) ?(?:50|300)(?![0-9,])",
)

const SKIP = /(\.test\.|price-config|_shared\/prices\.ts|node_modules|\/dist\/|\/drafts\/|\/docs\/|\/original\/|llms-full\.txt|\.md$|\.svg$|bun\.lock)/
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (SKIP.test(p.replace(/\\/g, "/"))) return []
    if (statSync(p).isDirectory()) return walk(p)
    return /\.(tsx?|mjs|html|yaml|txt)$/.test(n) ? [p] : []
  })
}
const ROOTS = ["src", "public", "data", "dpdp-firm", "dpdp-institution", "partner", "about", "ai-assistant", "app", "functions"].map((d) => join(APP, d))
const files = () => [join(APP, "index.html"), ...ROOTS.flatMap(walk), ...walk(join(REPO, "supabase", "functions"))]
/** Page blocks written by generate-prices.mjs are the one allowed place in a page. */
const withoutGenerated = (s: string) => s.replace(/<!-- BEGIN generated: price-[a-z-]+ -->[\s\S]*?<!-- END generated: price-[a-z-]+ -->/g, "")

describe("prices", () => {
  test("no price is typed into code, data or a page", () => {
    const found: string[] = []
    for (const f of files()) {
      withoutGenerated(read(f)).split("\n").forEach((line, i) => {
        // A comment is history, not a price that is used or shown.
        if (/^\s*(\/\/|\*|\/\*|#)/.test(line)) return
        const m = PRICE.exec(line)
        if (m) found.push(`${relative(REPO, f)}:${i + 1}: ${m[0]}`)
      })
    }
    expect(found).toEqual([])
  }, 60_000)
  test("the pattern does catch a typed price", () => {
    for (const s of ["only ₹4,999 a year", "const x = 499_900", "amount: 9900", "Rs 499 each"]) expect(PRICE.test(s)).toBe(true)
  })
  test("the generated files match data/prices.json", () => {
    expect(PRICES).toEqual(prices)
    const run = Bun.spawnSync(["node", "scripts/generate-prices.mjs", "--check"], { cwd: APP })
    expect(run.exitCode).toBe(0)
  })
  test("data/prices.json matches the first values the database is given", () => {
    const sql = read(join(REPO, "db", "pending-migrations", "0805_dpdp_price_settings.sql"))
    const values = /values \(1, ([0-9, ]+)\)\s*on conflict \(id\)/.exec(sql.replace(/\n\s*/g, " "))?.[1].split(",").map(Number)
    expect(values).toEqual([prices.firmYearlyPaise, prices.firmIncludedClients, prices.firmExtraClientYearlyPaise, prices.packPricePaise, prices.packDays,
      prices.packMaxClients, prices.organisationMonthlyPaise, prices.organisationYearlyMonths])
  })
})
