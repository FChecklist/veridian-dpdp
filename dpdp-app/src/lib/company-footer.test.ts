/// <reference types="bun-types" />
// 2 Jan 2027 (owner order): the copyright line, which names VERIDIAN only, is the LAST thing in the footer of every public page,
// in the exact wording. The year comes from data/veridian-facts.yaml. The legal pages (hand-kept HTML) carry the same line.
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { companyFooterHtml, companyFooterParts } from "./facts.mjs"
import { COMPANY_FOOTER_COPY, FACTS, FAMILY_BLOCK, HIDDEN_PAGES, LEGAL_PAGES, PUBLIC_PAGES, SITEMAP_PAGES, VERSION_LINE, TEMP_PAYTEST_LINK } from "./public-surface.mjs"

const root = join(import.meta.dir, "..", "..")
const read = (rel: string) => readFileSync(join(root, rel), "utf8")
const textOf = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()

const EXPECTED = "© 2026 VERIDIAN. All rights reserved."

describe("the copyright line", () => {
  test("reads exactly as the owner ordered it", () => {
    expect(textOf(companyFooterHtml(FACTS))).toBe(EXPECTED)
    expect(companyFooterHtml(FACTS)).not.toMatch(/IT SERVICES|Rajat|href=/i)
    expect(companyFooterHtml(FACTS)).not.toMatch(/CIN|GSTIN|Registered office|Indirapuram|@|\+91/)
    expect(COMPANY_FOOTER_COPY).toEqual(Object.values(companyFooterParts(FACTS)))
  })

  test("every public and hidden page carries it, as the last thing in the footer, after the legal links", () => {
    for (const p of [...PUBLIC_PAGES, ...HIDDEN_PAGES]) {
      const html = read(p.source)
      const footer = /<footer\b[\s\S]*?<\/footer>/.exec(html)?.[0]
      expect(footer, p.source).toBeDefined()
      const lines = footer!.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("<!--"))
      expect(lines[lines.length - 1], p.source).toBe("</footer>")
      expect(lines[lines.length - 2], p.source).toBe(companyFooterHtml(FACTS))
      expect(lines.findIndex((l) => l.includes('href="/terms/"')), p.source).toBeLessThan(lines.indexOf(companyFooterHtml(FACTS)))
      expect(textOf(footer!), p.source).toContain(EXPECTED)
    }
  })

  test("the eight legal pages carry it at the end of their footer too, with the same text", () => {
    expect(LEGAL_PAGES.length).toBe(8)
    for (const p of LEGAL_PAGES) {
      const footer = /<footer\b[\s\S]*?<\/footer>/.exec(read(p.source))![0]
      expect(textOf(footer), p.source).toContain(EXPECTED)
      expect(footer.trimEnd().endsWith(companyFooterHtml(FACTS).replace('class="footer-company"', 'class="company"') + "</footer>"), p.source).toBe(true)
    }
  })

  test("the facts file still holds the seller name and website (the legal pages use them) and the copyright year", () => {
    expect(FACTS.company.legal_name).toBe("IT SERVICES BY RAJAT AGARWAL")
    expect("cin" in FACTS.company).toBe(false)
    expect("gstin" in FACTS.company).toBe(false)
    expect(FACTS.company.website).toBe("itservices-rajat-agarwal.pages.dev")
    expect(FACTS.company.copyright_year).toBe(2026)
  })
})

describe("legal pages: search and sharing basics", () => {
  test("each has a title <= 70 chars, a 60-200 char description, canonical = the public-host URL, Open Graph + Twitter card, an icon", () => {
    for (const p of LEGAL_PAGES) {
      const html = read(p.source)
      const title = /<title>([^<]*)<\/title>/.exec(html)![1]!
      const description = /<meta name="description" content="([^"]*)">/.exec(html)![1]!
      expect(title.length, p.source).toBeLessThanOrEqual(70)
      expect(description.length, p.source).toBeGreaterThanOrEqual(60)
      expect(description.length, p.source).toBeLessThanOrEqual(200)
      expect(html, p.source).toContain(`<link rel="canonical" href="https://dpdp.veridian-aios.com${p.path}">`)
      expect(html, p.source).toContain(`<meta property="og:url" content="https://dpdp.veridian-aios.com${p.path}">`)
      expect(html, p.source).toContain('<meta property="og:image" content="https://dpdp.veridian-aios.com/og-image.png">')
      expect(html, p.source).toContain('<meta name="twitter:card" content="summary_large_image">')
      expect(html, p.source).toContain('<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png">')
      expect(html, p.source).not.toMatch(/<meta\s+name="robots"/i)
    }
  })

  test("all eight are in the sitemap list, after the public pages", () => {
    expect(SITEMAP_PAGES.slice(-8).map((p) => p.path)).toEqual(["/terms/", "/privacy/", "/disclaimer/", "/pricing/", "/refund/", "/shipping/", "/contact/", "/subprocessors/"])
  })

  test("the privacy notice says the public pages measure speed and errors, without cookies, and is dated", () => {
    const html = read("public/privacy/index.html")
    expect(html).toContain("Version 1.9 · Effective 2 December 2026")
    expect(html).toContain("Visit journey (public pages only)")
    expect(html).toContain("one random visitor-id cookie for a year")
    expect(html).toContain("gets no cookie and is only counted")
    expect(html).toContain("Kept for 365 days, then only anonymous totals remain")
    expect(html).toContain("Website measurement (public pages only)")
    expect(html).toContain("No cookie, no browser storage")
    expect(html).toContain("Do Not Track")
    expect(html).toContain("does not run on the signed-in application")
    expect(html).toContain("Records are kept for 90 days")
    // the audit-trail disclosure (owner spec 2026-10-06, item 7): what is logged, why, the retention, and what erasure does and does not remove
    expect(html).toContain("Audit log of activity in the application")
    expect(html).toContain("Rules 6 and 8(3)")
    expect(html).toContain("365 days, then deleted")
    expect(html).toContain("entries about you in the audit log")
    expect(html).toContain("We never e-mail the log itself")
  })
})

// 2026-10-18 (owner order, family web-quality checks C07/C08/C14): every public footer is `<footer class="... uf">`, holds working Terms / Privacy / Refund / Contact links
// and ONE shared block (the payments line), and still ends with the copyright line.
describe("the uniform footer (class uf) and the shared family block", () => {
  const trimLines = (h: string) => h.split("\n").map((l) => l.trim()).filter(Boolean).join("\n")
  const footerOf = (rel: string) => /<footer\b[\s\S]*?<\/footer>/.exec(read(rel))![0]
  const everyPage = [...PUBLIC_PAGES, ...HIDDEN_PAGES, ...LEGAL_PAGES]

  test("each public, hidden and legal page has exactly one <footer>, and it has class uf", () => {
    expect(everyPage.length).toBeGreaterThanOrEqual(15)
    for (const p of everyPage) {
      const html = read(p.source)
      expect(html.match(/<footer\b/g)?.length, p.source).toBe(1)
      expect(/<footer\b[^>]*\sclass="[^"]*\buf\b[^"]*"/.test(html), p.source).toBe(true)
    }
  })

  test("the family block is byte-identical on every page (apart from indentation) and equals the one function's output", () => {
    for (const p of everyPage) {
      const block = /<div class="uf-family">[\s\S]*?<\/div>/.exec(footerOf(p.source))?.[0]
      expect(block, p.source).toBeDefined()
      expect(trimLines(block!), p.source).toBe(trimLines(FAMILY_BLOCK))
    }
  })

  test("the block is the payments line only: no link to another product or maker (owner order, 2 Jan 2027)", () => {
    const text = textOf(FAMILY_BLOCK)
    expect(text).toBe("Payments Pay online by UPI, card or net banking through Razorpay.")
    expect(FAMILY_BLOCK).not.toMatch(/<a\b|paytest|Test a payment|uf-pay/i)
    for (const p of everyPage) expect(footerOf(p.source), p.source).not.toMatch(/Startup Coach|Rajat|IT SERVICES|same maker/i)
  })

  test("every footer on every page (generated, landing, legal) carries the version line and none carries a public payment-test or retired-game link", () => {
    for (const p of everyPage) {
      const footer = footerOf(p.source)
      expect(footer, p.source).toContain(VERSION_LINE)
      expect(footer.replaceAll(TEMP_PAYTEST_LINK, ""), p.source).not.toMatch(/paytest|Test a payment|corporate-[a-z-]+\.pages\.dev/i)
    }
  })

  test("every footer links Terms, Privacy, Refund and Contact (each a page that exists), and the family block sits before the company line, which stays last", () => {
    for (const p of everyPage) {
      const footer = footerOf(p.source)
      for (const [word, href] of [["Terms", "/terms/"], ["Privacy", "/privacy/"], ["Refund", "/refund/"], ["Contact", "/contact/"]] as const) {
        expect(new RegExp(`<a href="${href}">[^<]*${word}[^<]*</a>`).test(footer), `${p.source} ${word}`).toBe(true)
        expect(existsSync(join(root, "public", href, "index.html")), href).toBe(true)
      }
      const lines = footer.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("<!--") && l !== "</footer>")
      expect(footer.trimEnd().endsWith("</footer>"), p.source).toBe(true)
      // the last line of content before </footer> (on its own line, or on the same line for the hand-kept legal pages) is the copyright line
      expect(lines[lines.length - 1]!.replace(/<\/footer>$/, ""), p.source).toContain("All rights reserved")
      expect(lines[lines.length - 1]!.replace(/<\/footer>$/, "").startsWith("<p"), p.source).toBe(true)
      expect(footer.indexOf("uf-family"), p.source).toBeLessThan(footer.indexOf("All rights reserved"))
      expect(footer.indexOf('href="/terms/"'), p.source).toBeLessThan(footer.indexOf("uf-family"))
    }
  })

  test("the footer TEXT is the same on the home page, both edition landings and every generated page (the family check compares them)", () => {
    const want = textOf(footerOf("index.html"))
    for (const p of [...PUBLIC_PAGES, ...HIDDEN_PAGES]) expect(textOf(footerOf(p.source)), p.source).toBe(want)
  })

  test("the family block's CSS is the same in site.css (public pages) and legal.css (legal pages); text is >= 14px, links >= 44px, a light card", () => {
    const rules = (file: string) =>
      [...read(file).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:footer\s+)?(\.uf-family[^{]*)\{([^}]*)\}/g)].map((m) => `${m[1]!.trim()}{${m[2]!.trim()}}`)
    const site = rules("src/site.css")
    const legal = rules("public/legal/legal.css")
    expect(site.length).toBeGreaterThanOrEqual(8)
    expect(legal).toEqual(site)
    const all = site.join("\n")
    expect(all).toMatch(/\.uf-family\{[^}]*background:#fffdf9/)
    for (const m of all.matchAll(/font-size:(\d+)px/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(14)
    expect(all).toMatch(/\.uf-pay-link\{[^}]*min-height:44px/)
    expect(all).toMatch(/\.uf-links a\{[^}]*min-height:44px/)
  })
})
