/// <reference types="bun-types" />
// Release 0.2.2 (2 Dec 2026): the legal-page fixes the owner ordered. Every rule below is a plain "this must never come back" guard:
//   VP-2/VP-3  no public "Test a payment" link and no retired-game link in any footer
//   VP-4       no agree / accept / "I understand" tick box (a Terms link only)
//   VP-6       the home claim "uneditable record, held by a third party for 10 years" is gone
//   VP-8 + X8  money is written with the rupee sign, never "Rs"; and ONLY "India" is written for the seller's place --
//              never the street, building, city, state, postal code or a personal Gmail (owner ruling X8, binding)
//   VP-9       the footer version line, the "139" mark first in <body> on every page, and the health route /api/status/health
import { PRICES } from "./price-config.mjs"
import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { healthResponse, SITE_VERSION as HEALTH_VERSION } from "../../functions/api/status/_health"
import { HIDDEN_PAGES, LEGAL_PAGES, MARK_139, PRIVATE_PAGES, PUBLIC_PAGES, SITE_VERSION, VERSION_LINE, TEMP_PAYTEST_LINK } from "./public-surface.mjs"

const root = join(import.meta.dir, "..", "..")
const read = (rel: string) => readFileSync(join(root, rel), "utf8")

/** Every HTML page the site serves (the frozen /original/ export is a separate, noindex copy of an older product and is deliberately left out). */
const sources = (list: readonly { source?: string | null }[]) => list.map((p) => p.source).filter((s): s is string => !!s)
const DEPLOYED_HTML = [
  ...new Set([...sources(PUBLIC_PAGES), ...sources(HIDDEN_PAGES), ...sources(PRIVATE_PAGES), ...sources(LEGAL_PAGES), "public/404.html", "public/offline.html"]),
]

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(join(root, dir))) {
    const rel = dir ? `${dir}/${n}` : n
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out)
    else out.push(rel)
  }
  return out
}

/** Every text file a visitor or a crawler can be served from the source tree: the pages, the public folder (llms files, sitemap, manifest, version), the facts file and the app's own source. */
const SERVED_TEXT = [
  ...DEPLOYED_HTML,
  ...walk("public").filter((f) => /\.(txt|xml|json|webmanifest|html)$/.test(f) && !f.startsWith("public/original/") && !f.startsWith("public/legal/")),
  "data/veridian-facts.yaml",
]
const APP_SOURCE = [...walk("src"), ...walk("functions"), ...walk("scripts")].filter((f) => /\.(ts|tsx|mjs|css)$/.test(f) && !/\.test\.|\.d\.mts$/.test(f))
// The mail template for the receipt lives beside the Edge Functions (a separate deploy); it is checked here too because the owner's ruling names mail templates.
const MAIL_TEMPLATES = existsSync(join(root, "..", "supabase", "functions", "_shared", "billing-mail.ts")) ? ["../supabase/functions/_shared/billing-mail.ts"] : []

// The Next app's legal pages and the shared shell that prints the seller (src/components/LegalShell.tsx COMPANY) sit one level up in the repository. They print the same seller text, so the same ruling applies.
const ROOT_LEGAL_SOURCE = [
  "../src/components/LegalShell.tsx",
  "../src/app/disclaimer/page.tsx",
  "../src/app/privacy/page.tsx",
  "../src/app/terms/page.tsx",
  "../src/app/data-policy/page.tsx",
  ...(existsSync(join(root, "..", "src", "app", "dpdp")) ? walk("../src/app/dpdp").filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) : []),
].filter((f) => existsSync(join(root, f)))

// The built output, when a build has run (the build itself runs the same checks in scripts/check-public-surface.mjs).
const DIST = existsSync(join(root, "dist")) ? walk("dist").filter((f) => /\.(html|txt|xml|json|webmanifest)$/.test(f) && !f.startsWith("dist/original/")) : []

const ADDRESS_WORDS = /ghaziabad|shipra|indirapuram|b-1105|201014|uttar pradesh|@gmail\.com/i
const RS_MONEY = /\bRs\.? ?\d/

describe("VP-8 + owner ruling X8: only India, never the address or a personal Gmail", () => {
  test("no served page or file, no source file and no mail template names the street, building, city, state, postal code or a Gmail address", () => {
    const hits: string[] = []
    for (const f of [...SERVED_TEXT, ...DIST]) if (ADDRESS_WORDS.test(read(f))) hits.push(f)
    // scripts/check-public-surface.mjs names the words only to forbid them in the built output.
    for (const f of APP_SOURCE.filter((s) => s !== "scripts/check-public-surface.mjs")) if (ADDRESS_WORDS.test(read(f))) hits.push(f)
    for (const f of MAIL_TEMPLATES) if (ADDRESS_WORDS.test(read(f))) hits.push(f)
    for (const f of ROOT_LEGAL_SOURCE) if (ADDRESS_WORDS.test(read(f))) hits.push(f)
    expect(hits).toEqual([])
  })

  test("the shared legal shell prints exactly India and the single public e-mail (COMPANY.address, COMPANY.contactEmail)", () => {
    if (!existsSync(join(root, "..", "src", "components", "LegalShell.tsx"))) return
    const shell = read("../src/components/LegalShell.tsx")
    expect(shell).toMatch(/^ {2}address: "India",$/m)
    expect(shell).toMatch(/^ {2}contactEmail: "dpdp@veridian-aios\.com",$/m)
  })

  test("the seller's place is exactly 'India' in the facts file, and the structured data carries the country only", () => {
    expect(read("data/veridian-facts.yaml")).toMatch(/^ {2}address: India$/m)
    for (const f of ["index.html", "about/index.html", "dpdp-firm/index.html"]) {
      const html = read(f)
      expect(html, f).not.toContain("streetAddress")
      expect(html, f).toContain('"addressCountry": "IN"')
    }
  })

  test("the hand-kept legal pages still name the seller, say India, and give the single public e-mail address", () => {
    for (const p of LEGAL_PAGES) {
      const html = read(p.source)
      expect(html, p.source).toContain("IT SERVICES BY RAJAT AGARWAL")
      expect(html, p.source).toContain("dpdp@veridian-aios.com")
    }
    expect(read("public/terms/index.html")).toContain("the courts in New Delhi, India have exclusive jurisdiction")
  })
})

describe("VP-8: the rupee sign, never 'Rs'", () => {
  test("no served page, file or source line writes money as 'Rs 99'", () => {
    const hits: string[] = []
    for (const f of [...SERVED_TEXT, ...DIST]) if (RS_MONEY.test(read(f))) hits.push(f)
    for (const f of APP_SOURCE.filter((s) => /\.(ts|tsx|mjs)$/.test(s))) if (RS_MONEY.test(read(f))) hits.push(f)
    for (const f of MAIL_TEMPLATES) if (RS_MONEY.test(read(f)) || /\bRs \$\{/.test(read(f))) hits.push(f)
    expect(hits).toEqual([])
  })

  test("the pricing page shows rupee figures", () => {
    const text = read("public/pricing/index.html")
    expect(text).toContain(`₹${(PRICES.packPricePaise / 100).toLocaleString("en-IN")}`)
    expect(text).toContain(`₹${(PRICES.firmYearlyPaise / 100).toLocaleString("en-IN")}`)
  })
})

describe("VP-4: no agree, accept or 'I understand' tick box", () => {
  test("no served page carries a checkbox at all", () => {
    for (const f of DEPLOYED_HTML) expect(read(f), f).not.toMatch(/type=["']checkbox["']/i)
  })

  test("the partner-terms screen and the 'does not apply' screen have no checkbox and none of the old wording", () => {
    for (const f of ["src/components/SalesPartner.tsx", "src/components/onepage/JobActions.tsx"]) {
      const t = read(f)
      expect(t, f).not.toMatch(/type=["']checkbox["']/)
      expect(t, f).not.toMatch(/I have read the Sales Partner terms|I understand it is recorded|and I accept them|Accept the terms/)
    }
  })

  test("no component pairs a checkbox with agree / accept / I understand wording (the sign-up and payment tick boxes of TermsBox.tsx are the one documented exception: the database refuses without them, see the 0.2.2 changelog)", () => {
    const hits: string[] = []
    for (const f of walk("src/components").filter((s) => s.endsWith(".tsx"))) {
      if (f.endsWith("TermsBox.tsx")) continue
      const t = read(f)
      for (const m of t.matchAll(/type=["']checkbox["']/g)) {
        const near = t.slice(m.index!, m.index! + 700)
        if (/\b(agree|accept|I understand|I have read)\b/i.test(near)) hits.push(`${relative(root, join(root, f))} near offset ${m.index}`)
      }
    }
    expect(hits).toEqual([])
  })
})

describe("VP-2, VP-3, VP-6: links and claims that are gone", () => {
  test("no served page links the public payment test or a retired game site", () => {
    for (const f of [...DEPLOYED_HTML, ...DIST]) {
      const html = read(f)
      // The temporary page itself (CHG-DPDP-20261227-001) names its own script; no other page may mention it beyond the one footer link.
      if (!f.endsWith("paytest/index.html")) expect(html.replaceAll(TEMP_PAYTEST_LINK, ""), f).not.toMatch(/paytest|Test a payment/i)
      expect(html, f).not.toMatch(/corporate-[a-z-]+\.pages\.dev/i)
    }
  })

  test("the home claim about an uneditable record held by a third party for 10 years is gone from every surface", () => {
    for (const f of [...SERVED_TEXT, ...DIST]) {
      const t = read(f)
      expect(t, f).not.toMatch(/uneditable/i)
      expect(t, f).not.toMatch(/held by a third party/i)
    }
  })
})

describe("VP-9: version line, the 139 mark and the health route", () => {
  test("one version everywhere: package.json, public/version.json, the footer constant, the health route and the changelog's top entry", () => {
    const pkg = JSON.parse(read("package.json")).version
    expect(pkg).toBe("0.10.0")
    expect(JSON.parse(read("public/version.json")).version).toBe(pkg)
    expect(SITE_VERSION).toBe(pkg)
    expect(HEALTH_VERSION).toBe(pkg)
    expect(/^## (?:\[)?0\.2\.3/m.test(read("CHANGELOG.md"))).toBe(true)
    expect(read("CHANGELOG.md").indexOf("## 0.3.0")).toBeLessThan(read("CHANGELOG.md").indexOf("## 0.2.2"))
  })

  test("every footer on every served page says 'Version 0.10.0'", () => {
    expect(VERSION_LINE).toBe('<p class="footer-version">Version 0.10.0</p>')
    for (const f of DEPLOYED_HTML.filter((s) => !PRIVATE_PAGES.some((p) => p.source === s))) {
      expect(read(f), f).toContain(VERSION_LINE)
    }
  })

  test("the Devanagari 139 mark is the first child of <body> on every served page, top centre, small, aria-hidden", () => {
    expect(MARK_139).toContain(">१३९</div>")
    expect(MARK_139).toMatch(/left:50%/)
    expect(MARK_139).toMatch(/font:400 8px/)
    expect(DEPLOYED_HTML.length).toBeGreaterThanOrEqual(23)
    for (const f of [...DEPLOYED_HTML, ...DIST.filter((d) => d.endsWith(".html"))]) {
      const html = read(f)
      const after = /<body\b[^>]*>\s*([\s\S]{0,400})/i.exec(html)?.[1] ?? ""
      expect(after.startsWith(MARK_139), f).toBe(true)
    }
  })

  test("GET /api/status/health answers 200 with exactly {ok:true, version}, HEAD answers 200 with no body, other methods 405, and nothing is cached", async () => {
    const res = healthResponse("GET")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("application/json")
    expect(res.headers.get("cache-control")).toBe("no-store")
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toEqual({ ok: true, version: "0.10.0" })
    expect(Object.keys(body).sort()).toEqual(["ok", "version"])
    const head = healthResponse("HEAD")
    expect(head.status).toBe(200)
    expect(await head.text()).toBe("")
    for (const m of ["POST", "PUT", "DELETE", "PATCH"]) expect(healthResponse(m).status).toBe(405)
  })

  test("the health route reads no secret, no environment value and no database", () => {
    const code = read("functions/api/status/_health.ts") + read("functions/api/status/health.ts")
    expect(code).not.toMatch(/\benv\.|process\.env|SUPABASE_|SECRET|TOKEN|service_role|fetch\(/)
    expect(read("functions/api/status/health.ts")).toContain("healthResponse(ctx.request.method)")
  })
})

describe("the audit round of 2 Dec 2026: kind notice wording, delete never erase, one way to pay, softer claims", () => {
  const legalText = (p: string) => read(p)

  test("no legal page points to 'the address above/below': notices go by e-mail to dpdp@veridian-aios.com", () => {
    for (const p of LEGAL_PAGES) expect(legalText(p.source), p.source).not.toMatch(/the address (?:above|below)|in writing to the address/i)
    expect(read("public/terms/index.html")).toContain("Notices to us: by email to dpdp@veridian-aios.com.")
    expect(read("public/disclaimer/index.html")).toContain("Notices to us go by email to dpdp@veridian-aios.com.")
    expect(read("public/disclaimer/index.html")).toContain("write to us by email at dpdp@veridian-aios.com")
  })

  test("the words erase, erased, erasing and erasure are on no legal page, no public page and no llms file (delete is the word)", () => {
    for (const f of SERVED_TEXT.filter((s) => !s.endsWith("version.json"))) expect(read(f), f).not.toMatch(/\bera(?:se|sed|ses|sing|sure)\b/i)
  })

  test("the footer links are 44px high in both stylesheets", () => {
    for (const f of ["src/site.css", "public/legal/legal.css"]) {
      expect(read(f), f).toMatch(/\.uf-family \.uf-links a\{[^}]*min-height:44px/)
      expect(read(f), f).not.toMatch(/\.uf-links a\{[^}]*min-height:40px/)
    }
  })

  test("the receipt and reminder mail template writes the rupee sign, and its pinned tests do too", () => {
    if (!MAIL_TEMPLATES.length) return
    const mail = read("../supabase/functions/_shared/billing-mail.ts")
    expect(mail).toContain("`₹${(paise / 100).toLocaleString(\"en-IN\")}`")
    expect(mail).not.toMatch(/\bRs\b/)
  })

  test("the disclaimer says a dated record where changes are added and never overwritten, not 'unalterable'", () => {
    for (const f of SERVED_TEXT) expect(read(f), f).not.toMatch(/unalterable/i)
    expect(read("public/disclaimer/index.html")).toContain("keeps a dated record where changes are added and never overwritten")
  })

  test("the pricing page offers one way to pay: online (no bank transfer against an invoice), also on llms-full", () => {
    for (const f of ["public/pricing/index.html", "public/llms-full.txt"]) {
      const t = read(f)
      expect(t, f).not.toMatch(/by bank transfer against our invoice/i)
    }
    expect(read("public/pricing/index.html")).toContain("opens when you press Pay online in the app. Online payments")
  })

  test("the key-dates sentence on /about/ is kind and not absolute", () => {
    const about = read("about/index.html")
    expect(about).not.toMatch(/will need to show DPDP compliance/)
    expect(about).toContain("may be asked about DPDP compliance from 13 May 2027")
  })

  test("Privacy and Disclaimer carry a new version and effective date; the Terms keep their acceptance version and say when the wording was updated", () => {
    expect(read("public/privacy/index.html")).toContain("Version 1.9 · Effective 2 December 2026")
    expect(read("public/disclaimer/index.html")).toContain("Version 1.1 · Effective 2 December 2026")
    const terms = read("public/terms/index.html")
    expect(terms).toContain("Version 2026-10-13")
    expect(terms).toContain("Notice and place wording updated 27 December 2026")
  })

  test("the partner-terms screen says that pressing Continue records the acceptance", () => {
    expect(read("src/components/SalesPartner.tsx")).toContain("Pressing Continue records, with the date, that you have accepted the Sales Partner terms")
  })
})
