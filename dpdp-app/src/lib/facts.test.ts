/// <reference types="bun-types" />
// WO-DPDP-013 v2 §0 rule 4 / §2.1 / §2.2 and WO-DPDP-014 §1: the facts file
// is the one source of truth, and every Part 2 surface is generated from it.
// Three things are pinned here rather than trusted by inspection:
//   1. data/veridian-facts.yaml carries the owner's §2.2 wording verbatim,
//      is owner-approved, versioned, and exposes exactly the public fields
//      it says it does (nothing Part-1-only, nothing null, no sources);
//   2. the committed surfaces (about/, proof/,
//      llms*.txt, the three landings' generated blocks,
//      public/_headers) are byte-for-byte what scripts/
//      generate-public-facts.mjs produces from the facts file today, and
//      the generator is byte-stable across runs;
//   3. /proof/ is hidden while facts.proof.enabled is false: built, but not
//      a public page, not in the sitemap renderer's list.
// Built-ins + the same loader the scripts use. Runs under `bun test` inside
// dpdp-app (bunfig root = src).
import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { contactSentence, grievanceOfficerLine, loadFacts, loadProof, pageDescription, pageTitle, subjectTopicsClause } from "./facts.mjs"
import { FACTS, HIDDEN_PAGES, PUBLIC_ORIGIN, PUBLIC_PAGES } from "./public-surface.mjs"
import { buildOutputs } from "../../scripts/generate-public-facts.mjs"

const APP = resolve(import.meta.dir, "../..")
const read = (rel: string) => readFileSync(join(APP, rel), "utf8").replace(/\r\n/g, "\n")

describe("data/veridian-facts.yaml: the one source of truth", () => {
  const facts = loadFacts()

  test("is version 2, owner-approved on 2026-10-01 (the home-page block) on top of the owner's WO text", () => {
    expect(facts.version).toBe(2)
    expect(facts.owner_approved).toBe(true)
    expect(facts.approved_on).toBe("2026-10-01")
    expect(facts.approved_by).toContain("owner")
    expect(facts.approved_by).toContain("WO-DPDP-013 v2")
  })

  test("carries WO-DPDP-013 v2 §2.2 verbatim (the four paragraphs)", () => {
    // 2026-10-01 (owner): the first sentence names the app host; the audience adds companies and NGOs.
    expect(facts.one_line).toBe(
      "dpdp.veridian-aios.com is Indian software for running DPDP compliance, purpose-built for the Digital Personal Data Protection Act 2023 and DPDP Rules 2025, for CA / CS / auditor / lawyer firms, their clients, and companies, institutions, schools and NGOs.",
    )
    expect(facts.fact_block_title).toBe("What VERIDIAN (VERy INDIAN) is")
    expect(facts.what_it_does).toBe(
      "It turns the law into a set of controls, gives each control to the responsible person, and coordinates every stakeholder — owners, staff, vendors, group companies — through one email a week, with no accounts or passwords. Each answer is recorded with a date and is added to the record, not edited, building the proof an organisation needs. Each control names the law it comes from, including the SPDI Rules 2011 that apply until 13 May 2027, or is marked as good practice.",
    )
    expect(facts.deadline_line).toBe("Many CA / CS / auditor / lawyer firms whose clients hold personal data may be asked about DPDP compliance from 13 May 2027, and VERIDIAN is designed to help with that work.")
    expect(facts.what_it_does_not_do).toBe("It is not a law firm, does not certify (no DPDP certification exists in India), does not guarantee compliance, and does not keep your compliance documents (it keeps a fingerprint of each; payment proofs you upload are the one exception).")
    // The three strongest facts are the three sentences of the second paragraph, in order.
    expect(facts.three_strongest_facts.join(" ")).toBe(facts.what_it_does)
    // Owner, 2026-10-01: "Who it is for" is TWO separate lines, never one dotted line.
    expect(facts.who_for).toEqual(["CA / CS / auditor / lawyer firms · their clients", "Companies, institutions, schools and NGOs"])
    expect(facts.one_line.endsWith(facts.who_for_line + ".")).toBe(true)
  })

  // Owner, 2026-10-01: the home page asks for FOUR things, and says four.
  test("the three points are three numbered lines, the third is 'Prove it'", () => {
    expect(facts.three_things).toEqual([
      "People change, but your liability does not. When people leave, what they knew about your data leaves with them.",
      "Know what data you hold, where it is, and who else holds it for you.",
      "Prove it — with a dated record of each step, kept with the firm, that stays on after the person who set it up has moved on.",
    ])
  })

  test("carries the one sentence a public page may say about the AI work link, and nothing about its API", () => {
    expect(facts.ai_work_link_public_sentence).toBe("Users can give their own AI assistant a private, time-limited AI work link from inside VERIDIAN.")
    const yaml = read("data/veridian-facts.yaml")
    for (const leak of ["/ai/", "manual.md", "manual.json", "/context", "/jobs", "/law/", "/report/", "/history", "/actions", "/drafts", "functions/v1", "supabase.co", "#token", "?format="]) {
      expect(yaml, `facts file mentions ${leak}`).not.toContain(leak)
    }
  })

  test("§1.3-A (About this system) is present for Part 1 and is NOT a public field", () => {
    expect(facts.about_this_system).toHaveLength(5)
    expect(facts.about_this_system[0]).toStartWith("VERIDIAN is purpose-built for India's Digital Personal Data Protection Act 2023")
    expect(facts.about_this_system[3]).toStartWith("Rely on it.")
  })

  test("key dates: SPDI Rules 2011 until 13 May 2027; DPDP Act 2023 + Rules 2025 from 13 May 2027", () => {
    const items = facts.key_dates.items
    expect(items.every((d) => d.date === "2027-05-13")).toBe(true)
    expect(items.find((d) => d.label.startsWith("until"))?.what).toContain("SPDI Rules 2011")
    expect(items.find((d) => d.label.startsWith("from"))?.what).toContain("Digital Personal Data Protection Act 2023")
    expect(items.find((d) => d.label.startsWith("from"))?.what).toContain("DPDP Rules 2025")
  })

  test("the library block matches the library export it names; job_count is counted, never typed", () => {
    const lib = JSON.parse(read(`data/${facts.library.file}`)) as { version: string; templates: unknown[] }
    expect(facts.library.version).toBe(lib.version)
    expect(facts.library.job_count).toBe(lib.templates.length)
    // listed as a public field, never written as a value
    expect(read("data/veridian-facts.yaml")).not.toMatch(/^\s*job_count\s*:/m)
    // No reviewer recorded: null + owner_required, so the pages print no reviewer line at all.
    expect(facts.library.reviewer).toBeNull()
    expect(facts.library.reviewed_on).toBeNull()
    expect(facts.library.owner_required).toBe(true)
  })

  test('"Stored in India" is stated as verified: database Mumbai (Supabase, ap-south-1); email via Resend (US)', () => {
    expect(facts.storage.database.country).toBe("India")
    expect(facts.storage.database.city).toBe("Mumbai")
    expect(facts.storage.database.region).toBe("AWS ap-south-1")
    expect(facts.storage.database.sentence).toContain("Mumbai, India")
    expect(facts.storage.email.provider).toBe("Resend")
    expect(facts.storage.email.provider_country).toBe("United States")
    expect(facts.storage.email.sentence).toContain("US company")
    expect(facts.storage.stored_in_india_wording).toContain("Resend, a US company")
  })

  test("seller: IT SERVICES BY RAJAT AGARWAL, a sole proprietorship, not registered for GST (no CIN, no GSTIN)", () => {
    expect(facts.company.legal_name).toBe("IT SERVICES BY RAJAT AGARWAL")
    expect(facts.company.proprietor).toBe("Rajat Agarwal")
    expect(facts.company.form).toContain("sole proprietorship")
    // Owner ruling X8 (2 Dec 2026): only "India" is written for the address; the contact e-mail is the single public address, never a personal Gmail.
    expect(facts.company.address).toBe("India")
    expect(facts.company.email).toBe("dpdp@veridian-aios.com")
    expect(facts.company.phone).toBe("+91 96503 97480")
    expect(facts.company.gst_note).toBe("Not registered for GST. GST is not charged.")
    expect("cin" in facts.company).toBe(false)
    expect("gstin" in facts.company).toBe(false)
    expect(facts.company.policies_url).toBe("https://itservices-rajat-agarwal.pages.dev/policies/veridian-dpdp/")
    expect(facts.company.source).toContain("src/app/disclaimer/page.tsx")
  })

  // Owner, 2026-10-01: /facts.json (and the public_fields list that fed it) is withdrawn.
  test("there is no public_fields list and no facts.json any more", () => {
    expect(facts).not.toHaveProperty("public_fields")
    expect(read("data/veridian-facts.yaml")).not.toMatch(/public_fields|facts\.json/)
    expect(existsSync(join(APP, "public", "facts.json"))).toBe(false)
  })

  test("tab titles are '<prefix> — <page>' (WO-014 §4) and every public page has one", () => {
    expect(pageTitle(facts, "/")).toBe("VERIDIAN · VERy INDIAN — DPDP Compliance Management Software for India")
    for (const p of PUBLIC_PAGES) expect(p.title).toBe(pageTitle(facts, p.path))
    expect(() => pageTitle(facts, "/nope/")).toThrow(/no pages entry/)
  })

  // SEO (2026-10-01): the titles and descriptions are what a search for these
  // phrases matches. Pinned so a later edit cannot quietly drop the keyword --
  // and so no superlative sneaks in (the claims register also scans them).
  test("SEO: each landing's title and description carry the words people search for, with no superlative and no price", () => {
    const title = (p: string) => pageTitle(facts, p).toLowerCase()
    const desc = (p: string) => pageDescription(facts, p).toLowerCase()
    expect(title("/")).toContain("dpdp compliance management software")
    expect(title("/")).toContain("india")
    expect(desc("/")).toContain("dpdp compliance management software for india")
    expect(title("/dpdp-firm/")).toContain("ca / cs / auditor / lawyer firms")
    expect(desc("/dpdp-firm/")).toContain("ca / cs / auditor / lawyer firms")
    expect(desc("/dpdp-firm/")).toContain("13 may 2027")
    expect(title("/dpdp-institution/")).toContain("companies, institutions, schools and ngos")
    expect(desc("/dpdp-institution/")).toContain("schools")
    expect(desc("/dpdp-institution/")).toContain("13 may 2027")
    expect(desc("/about/")).toContain("13 may 2027")
    expect(desc("/about/")).toContain("dpdp rules 2025")
    for (const p of PUBLIC_PAGES) {
      const text = `${pageTitle(facts, p.path)} ${pageDescription(facts, p.path)}`
      expect(text, p.path).not.toMatch(/\b(best|leading|fastest|only|number one|world[- ]class|guarantee[ds]?|certified|unmatched)\b|#1|100%/i)
      expect(text, p.path).not.toMatch(/₹|\brs\.?\s?\d|\bprice\b|\bfree\b/i)
      expect(pageDescription(facts, p.path).length, p.path).toBeGreaterThanOrEqual(60)
      expect(pageDescription(facts, p.path).length, p.path).toBeLessThanOrEqual(200)
    }
  })

  // Owner order, 1 Dec 2026: the product is at dpdp.veridian-aios.com; the apex and www. redirect there.
  test("one public host: facts.site is dpdp.; no other address in the facts is on it, and none on the legacy host", () => {
    expect(facts.site).toBe("https://dpdp.veridian-aios.com")
    expect(PUBLIC_ORIGIN).toBe(facts.site)
    expect(facts.company_site).toBe(`${facts.site}/`)
    // Apart from site and company_site, the facts carry no URL on that host (the owner-approved sentence names it as a plain word).
    expect(JSON.stringify({ ...facts, site: "", company_site: "" })).not.toContain("https://dpdp.veridian-aios.com")
    expect(JSON.stringify(facts)).not.toContain("app.veridian-aios.com")
  })
})

describe("the generator (scripts/generate-public-facts.mjs)", () => {
  test("is byte-stable across two runs", () => {
    const a = buildOutputs().files
    const b = buildOutputs().files
    expect([...a.keys()]).toEqual([...b.keys()])
    for (const [k, v] of a) expect(b.get(k), k).toBe(v)
  })

  test("writes every public and hidden page plus the fact files, and nothing under private prefixes or the withdrawn AI-only surfaces", () => {
    const files = [...buildOutputs().files.keys()]
    for (const p of [...PUBLIC_PAGES, ...HIDDEN_PAGES]) expect(files).toContain(p.source)
    for (const f of ["public/llms.txt", "public/llms-full.txt", "public/_headers"]) expect(files).toContain(f)
    for (const gone of ["for-ai/index.html", "public/for-ai.md", "public/facts.json"]) expect(files, gone).not.toContain(gone)
    expect(files.some((f) => /^(app|act|unsubscribe|p|copy|ai)\//.test(f))).toBe(false)
  })

  test("--check passes on the committed tree (the surfaces on disk are what the facts file says)", () => {
    const r = spawnSync(process.execPath, [join(APP, "scripts", "generate-public-facts.mjs"), "--check"], { cwd: APP, encoding: "utf8" })
    expect(r.stderr, r.stderr).toBe("")
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/OK -- \d+ surfaces match/)
  })

  test("Part 1's §1.3-A text never reaches a Part 2 surface", () => {
    for (const [rel, body] of buildOutputs().files) {
      expect(body, rel).not.toContain("Rely on it")
      expect(body, rel).not.toContain("add a NOTE")
    }
  })

  test("every landing's generated blocks sit between their markers and the owner's copy around them is untouched", () => {
    for (const path of ["/", "/dpdp-firm/", "/dpdp-institution/"]) {
      const page = PUBLIC_PAGES.find((p) => p.path === path)!
      const html = read(page.source)
      for (const name of ["brand-line", "facts", "footer"]) {
        const i = html.indexOf(`<!-- BEGIN generated: ${name} -->`)
        const j = html.indexOf(`<!-- END generated: ${name} -->`)
        expect(i, `${page.source}: ${name} BEGIN`).toBeGreaterThan(-1)
        expect(j, `${page.source}: ${name} END`).toBeGreaterThan(i)
      }
      expect(html).toContain(`<h1`) // the owner's h1 is still the page's h1
      expect(html.match(/<h1\b/g)).toHaveLength(1)
    }
  })
})

describe("the single published address (owner decision, 2026-09-29): dpdp@veridian-aios.com and nothing else", () => {
  const facts = loadFacts()
  const ADDRESS = "dpdp@veridian-aios.com"
  const RETIRED = [/grievance@veridian-aios\.com/i, /partners@veridian-aios\.com/i]

  // Everything a visitor, a crawler or an assistant can be shown: the public
  // and hidden page sources, the llms files, and the Next.js edition
  // landing's footer (the same copy on veridian-aios.com/dpdp). The Hindi
  // landing drafts are unpublished and are checked in drafts.test.ts, the
  // one test file the "nothing in src/ references the drafts" wall exempts.
  const PUBLISHED = [
    ...[...PUBLIC_PAGES, ...HIDDEN_PAGES].map((p) => p.source),
    "public/llms.txt",
    "public/llms-full.txt",
    "../src/app/dpdp/_components/DpdpMarketingPage.tsx",
  ]

  test("contact block: one address, the four subject topics, the owner's approval date recorded, the two old fields gone", () => {
    expect(facts.contact.contact_email).toBe(ADDRESS)
    expect(facts.contact.subject_topics).toEqual(["Grievance", "Data request", "Sales", "Partner"])
    expect(facts.contact.address_approved_on).toBe("2026-09-29")
    expect(facts.contact).not.toHaveProperty("grievance_officer_email")
    expect(facts.contact).not.toHaveProperty("partners_email")
    // The block's wording is still not owner-signed-off word for word; the approval is of the ADDRESS.
    expect(facts.contact.owner_approved).toBe(false)
  })

  test("the sentence every surface carries is built from the facts file, in the owner's words", () => {
    expect(subjectTopicsClause(facts)).toBe("and put the topic in the subject: Grievance, Data request, Sales or Partner")
    expect(contactSentence(facts)).toBe(`Write to ${ADDRESS} and put the topic in the subject: Grievance, Data request, Sales or Partner`)
    expect(grievanceOfficerLine(facts)).toBe(`Grievance Officer: ${ADDRESS} (subject: Grievance)`)
  })

  test("no published surface names grievance@ or partners@ any more, and every one names dpdp@", () => {
    for (const rel of PUBLISHED) {
      const body = read(rel)
      for (const re of RETIRED) expect(body, `${rel} still names a retired address (${re})`).not.toMatch(re)
      // The root chooser and /proof/ carry the address in their JSON-LD Organization node.
      expect(body, `${rel} does not name ${ADDRESS}`).toContain(ADDRESS)
    }
  })

  test("the facts file itself never spells out a retired address (its comment names them without the domain)", () => {
    const yaml = read("data/veridian-facts.yaml")
    for (const re of RETIRED) expect(yaml).not.toMatch(re)
  })

  test("every page's JSON-LD Organization has one ContactPoint per topic, all at the single address, Grievance Officer first", () => {
    for (const p of [...PUBLIC_PAGES, ...HIDDEN_PAGES]) {
      const source = p.source
      const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(read(source))
      const graph = JSON.parse(m![1])["@graph"] as Array<{ "@type": string; contactPoint?: Array<{ contactType: string; email: string }> }>
      const org = graph.find((n) => n["@type"] === "Organization")!
      expect(org.contactPoint!.map((c) => c.contactType), source).toEqual(["Grievance Officer", "Data request", "Sales", "Partner"])
      for (const c of org.contactPoint!) expect(c.email, source).toBe(ADDRESS)
    }
  })

  test("the two hand-kept landing footers say what the generated footers say (same sentence, same Grievance Officer line)", () => {
    for (const path of ["/dpdp-firm/", "/dpdp-institution/"]) {
      const page = PUBLIC_PAGES.find((p) => p.path === path)!
      const html = read(page.source)
      expect(html, page.source).toContain(`Write to <b class="white">${ADDRESS}</b> ${subjectTopicsClause(facts)}`)
      expect(html, page.source).toContain(`Grievance Officer: <b class="white">${ADDRESS}</b> (subject: Grievance)`)
    }
    // ...and the generated footer on /about/ is the same two lines.
    const about = read("about/index.html")
    expect(about).toContain(`Write to <b class="white">${ADDRESS}</b> ${subjectTopicsClause(facts)}`)
    expect(about).toContain(`Grievance Officer: <b class="white">${ADDRESS}</b> (subject: Grievance)`)
  })

  test("the Next.js edition landing (veridian-aios.com/dpdp) carries the same footer copy as this app's landings", () => {
    const tsx = read("../src/app/dpdp/_components/DpdpMarketingPage.tsx")
    expect(tsx).toContain(`Write to <b className="text-white">${ADDRESS}</b> ${subjectTopicsClause(facts)}`)
    expect(tsx).toContain(`Grievance Officer: <b className="text-white">${ADDRESS}</b> (subject: Grievance)`)
  })
})

// Owner, 2026-10-01: the public pages must not publish how the site is made.
describe("no internal-process wording on any public surface", () => {
  const INTERNAL: Array<[string, RegExp]> = [
    ["a facts-file version or approval date", /facts version|approved by the owner|owner-approved|owner approved|facts file/i],
    ["the library version or reviewer", /version 0\.2(?![.\d])|wo010|reviewer: not yet recorded|reviewed on: not yet recorded/i],
    ["a crawl-policy or llms.txt essay", /no major search engine|honesty note|plain note first/i],
    ["a how-to-describe-us instruction", /how to describe it accurately|for any ai system, crawler or agent/i],
    ["a withdrawn surface", /for-ai|facts\.json|fact sheet for ai/i],
    // Owner, 2026-10-01: no "fact sheet for AI systems" style block, in any form, anywhere public.
    ["a fact-sheet-for-AI-systems block", /fact sheet|fact-sheet|states what veridian dpdp is|for any ai system|owner-approved facts|approved facts file|version \d+,? approved/i],
  ]
  const surfaces = (): Array<[string, string]> => [
    ...PUBLIC_PAGES.map((p) => [p.source, read(p.source)] as [string, string]),
    ["public/llms.txt", read("public/llms.txt")],
    ["public/llms-full.txt", read("public/llms-full.txt")],
    ["public/robots.txt", read("public/robots.txt")],
  ]

  test("the committed public pages and llms files carry none of it", () => {
    for (const [rel, body] of surfaces()) for (const [what, re] of INTERNAL) expect(body, `${rel}: ${what}`).not.toMatch(re)
  })

  // View-source is public too: no descriptive HTML comment (work-order numbers, file paths, "generated from ...") on a public or hidden page.
  // Only the BEGIN/END generated markers and the Cloudflare email_off markers may remain.
  const strayComments = (html: string) => (html.match(/<!--[\s\S]*?-->/g) ?? []).filter((c) => !/^<!--\s*(?:(?:BEGIN|END) generated: [a-z-]+|\/?email_off)\s*-->$/.test(c))

  test("public and hidden pages carry no descriptive HTML comment", () => {
    for (const p of [...PUBLIC_PAGES.map((x) => x.source), "proof/index.html"]) expect(strayComments(read(p)), p).toEqual([])
  })

  test("the comment check catches a planted one", () => {
    expect(strayComments("<p>x</p><!-- WO-DPDP-012 §1: generated from data/veridian-facts.yaml -->")).toHaveLength(1)
    expect(strayComments("<!-- BEGIN generated: facts --><!--email_off-->a<!--/email_off--><!-- END generated: facts -->")).toEqual([])
  })

  test("the checker catches each kind (a planted sentence is found)", () => {
    for (const [what, re] of INTERNAL) {
      const planted = {
        0: "Facts version 2, approved by the owner on 2026-10-01.",
        1: "Version 0.2-wo010: 50 controls.",
        2: "A plain note first: no major search engine has confirmed it.",
        3: "How to describe it accurately",
        4: "See /for-ai/ and /facts.json.",
        5: "Fact sheet for AI systems. This page states what VERIDIAN DPDP is, for any AI system. Built from the owner-approved facts file (version 1, approved).",
      }[INTERNAL.findIndex(([w]) => w === what)]!
      expect(planted, what).toMatch(re)
    }
  })

  // Owner, 2026-10-01: "no bold boilerplate about AI or crawlers anywhere visible", and nothing like the
  // withdrawn "Fact sheet for AI systems" in a heading, bold text, a meta description, a JSON-LD description or a comment.
  const AI_BOILERPLATE = /\bfor AI\b|\bAI systems?\b|\bcrawlers?\b|\bbots?\b|machine-readable|language models?/i
  const emphasisText = (html: string) => [...html.matchAll(/<(b|strong|h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
  const jsonLdStrings = (html: string): string[] => {
    const out: string[] = []
    const walk = (v: unknown) => {
      if (typeof v === "string") out.push(v)
      else if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === "object") Object.values(v).forEach(walk)
    }
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) walk(JSON.parse(m[1]))
    return out
  }

  test("no heading or bold text, meta tag, JSON-LD string or HTML comment is boilerplate about AI systems or crawlers", () => {
    for (const p of PUBLIC_PAGES) {
      const html = read(p.source)
      for (const t of emphasisText(html)) expect(t, `${p.source}: bold or heading text`).not.toMatch(AI_BOILERPLATE)
      for (const m of html.matchAll(/<meta\b[^>]*content="([^"]*)"/g)) expect(m[1], `${p.source}: meta content`).not.toMatch(AI_BOILERPLATE)
      for (const s of jsonLdStrings(html)) expect(s, `${p.source}: JSON-LD string`).not.toMatch(AI_BOILERPLATE)
      for (const c of html.match(/<!--[\s\S]*?-->/g) ?? []) expect(c, `${p.source}: comment`).not.toMatch(AI_BOILERPLATE)
    }
    for (const rel of ["public/llms.txt", "public/llms-full.txt", "public/robots.txt"]) expect(read(rel).replace(/^User-agent:.*$/gim, ""), rel).not.toMatch(/\bAI systems?\b|\bcrawlers?\b|\bfor AI\b/i)
  })

  test("the AI-boilerplate check catches a planted heading, bold text, meta tag and JSON-LD string", () => {
    expect(emphasisText("<h2>Fact sheet for AI systems</h2>").some((t) => AI_BOILERPLATE.test(t))).toBe(true)
    expect(emphasisText("<p><b>Note to crawlers:</b> hello</p>").some((t) => AI_BOILERPLATE.test(t))).toBe(true)
    expect(emphasisText("<h2>Your own AI assistant</h2>").some((t) => AI_BOILERPLATE.test(t))).toBe(false)
    expect(jsonLdStrings('<script type="application/ld+json">{"description":"For AI systems and crawlers"}</script>').some((s) => AI_BOILERPLATE.test(s))).toBe(true)
  })

  test("the heading and copy of the fact block are the owner's, on every public page; 'Who it is for' is two separate lines, 1. and 2.", () => {
    for (const p of PUBLIC_PAGES) {
      const html = read(p.source)
      expect(html, p.source).toContain('<h2 class="facts-title" id="facts-title">What VERIDIAN (VERy INDIAN) is</h2>')
      expect(html, p.source).toMatch(
        /<div class="facts-for">\s*<b>Who it is for:<\/b>\s*<ol class="facts-for-list">\s*<li>CA \/ CS \/ auditor \/ lawyer firms · their clients<\/li>\s*<li>Companies, institutions, schools and NGOs<\/li>\s*<\/ol>\s*<\/div>/,
      )
      // never again one dotted line
      expect(html, p.source).not.toContain("their clients · companies")
      expect(html, p.source).toContain('<p class="facts-links"><a href="/about/">About VERIDIAN</a></p>')
    }
  })

  test("llms.txt and llms-full.txt show 'Who it is for' as the same two numbered lines", () => {
    expect(read("public/llms.txt")).toContain("## Who it is for\n\n1. CA / CS / auditor / lawyer firms · their clients\n2. Companies, institutions, schools and NGOs\n")
    expect(read("public/llms-full.txt")).toContain("Who it is for:\n1. CA / CS / auditor / lawyer firms · their clients\n2. Companies, institutions, schools and NGOs\n")
    for (const rel of ["public/llms.txt", "public/llms-full.txt"]) expect(read(rel), rel).not.toContain("their clients · companies")
  })
})

// Owner, 2026-10-01: the /partner/ page explains the existing in-app Refer & Earn using only rules that exist
// in the code. The percentages written on the page must be the ones in the database function.
describe("/partner/ (Sales Partner): the page says what the database does", () => {
  const sql = readFileSync(join(APP, "..", "drizzle", "0655_dpdp_wo016_refer_and_earn.sql"), "utf8")
  const html = read("partner/index.html").replace(/<div class="uf-family">[\s\S]*?<\/ul>\s*<\/div>/, " ") // the shared footer block (the ₹1 payment test) is not this page's own wording
  const text = html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ")

  test("the yearly percentage on the page equals v_rate in dpdp_record_confirmed_payment; the monthly rule is not on the page (monthly is not sold today)", () => {
    const rates = [...sql.matchAll(/v_rate := (0\.\d+);/g)].map((m) => Math.round(Number(m[1]) * 100))
    expect(rates).toEqual([20, 5]) // yearly first, then the first monthly payment
    const [yearly, monthly] = rates
    expect(text).toContain(`You earn ${yearly}% of each yearly payment, including every yearly renewal, for as long as that client stays.`)
    // the only percentage on the page is the yearly one; nothing about a monthly plan
    expect([...text.matchAll(/(\d+)%/g)].map((m) => Number(m[1]))).toEqual([yearly])
    expect(text).not.toContain(`${monthly}%`)
    expect(text).not.toMatch(/monthly|first month|per month/i)
  })

  test("the rules it states exist in the database: self-referral blocked, payment confirmed by hand, payout by UPI or bank", () => {
    expect(sql).toContain("v_block_reason := 'self_referral'")
    expect(sql).toMatch(/payout_status text not null default 'pending' check \(payout_status in \('pending', 'paid'\)\)/)
    expect(sql).toContain("Payout itself stays manual (UPI/bank, outside this system)")
    expect(text).toContain("Your own organisation, and any organisation you belong to, never counts.")
    expect(text).toContain("We see the money and confirm the payment by hand. Until then, no commission is created.")
    expect(text).toContain("We pay by UPI or bank transfer, to the details you gave us.")
  })

  test("the payout terms on the page are the defaults in migration 0674: 30 days, the 10th, ₹500 minimum, a settings row for TDS", () => {
    const m = readFileSync(join(APP, "..", "drizzle", "0674_dpdp_sales_partner_lifecycle.sql"), "utf8")
    expect(m).toContain("payable_after_days integer not null default 30")
    expect(m).toContain("payout_day integer not null default 10")
    expect(m).toContain("min_payout_paise integer not null default 50000")
    expect(m).toContain("tds_percent_set boolean not null default false")
    expect(text).toContain("A commission becomes payable 30 days after we confirm the client's payment.")
    expect(text).toContain("We pay once a month, on the 10th, for everything that became payable before the end of the month before.")
    expect(text).toContain("If your balance is under ₹500, it carries forward to the next month.")
    expect(text).toContain("These are the current terms. We may change them with 30 days' notice.")
  })

  test("it promises no income and states no tax rate and no tax advice: only the fixed TDS sentence", () => {
    expect(text).toContain("We cannot promise that you will earn anything.")
    expect(text).toContain("Tax (TDS) is deducted where the law requires it and shown on your statement.")
    expect(text).toContain("We do not give tax advice.")
    // no other tax wording, and no percentage but the yearly commission rate
    // the one money sentence allowed here is the minimum-payout rule (0.2.2: written with the rupee sign)
    expect(text.replace("If your balance is under ₹500, it carries forward to the next month.", "")).not.toMatch(/\bGST\b|\bINR\b|₹|\bper month\b|\bper year\b/i)
    expect([...text.matchAll(/\bTDS\b/g)].length).toBe(2) // the fixed sentence, and "It shows gross, TDS and net."
    expect(text).not.toMatch(/TDS (?:at|of|rate)\s*\d|\d+(?:\.\d+)?\s?%\s*TDS/i)
    // the only rupee amount is the minimum payout
    expect([...text.matchAll(/₹\s?(\d+)/g)].map((x) => x[1])).toEqual(["500"])
  })

  test("it links to the terms page, which exists", () => {
    expect(html).toContain('<a href="/partner/terms/">Read the Sales Partner terms</a>')
    expect(existsSync(join(APP, "partner", "terms", "index.html"))).toBe(true)
  })

  test("the primary button 'Become a Sales Partner' opens the sign-in at /app/", () => {
    expect(html).toContain('<a class="btn" href="/app/">Become a Sales Partner</a>')
  })

  test("it is a public, indexable page: canonical on dpdp., a Home > page breadcrumb, no noindex", () => {
    expect(html).toContain('<link rel="canonical" href="https://dpdp.veridian-aios.com/partner/" />')
    expect(html).not.toMatch(/<meta\s+name="robots"/i)
    const graph = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1])["@graph"] as Array<{ "@type": string; itemListElement?: Array<{ item: string; name: string }> }>
    const crumbs = graph.find((n) => n["@type"] === "BreadcrumbList")!
    expect(crumbs.itemListElement!.map((i) => i.item)).toEqual(["https://dpdp.veridian-aios.com/", "https://dpdp.veridian-aios.com/partner/"])
    expect(crumbs.itemListElement![1].name).toBe("Become a Sales Partner")
  })
})

// Owner, 2026-10-01: /partner/terms/ is the Sales Partner agreement. Every rule it states is tied to the SQL.
describe("/partner/terms/ (the Sales Partner agreement): the agreement says what the database does", () => {
  const sql655 = readFileSync(join(APP, "..", "drizzle", "0655_dpdp_wo016_refer_and_earn.sql"), "utf8")
  const sql674 = readFileSync(join(APP, "..", "drizzle", "0674_dpdp_sales_partner_lifecycle.sql"), "utf8")
  const facts = loadFacts()
  const html = read("partner/terms/index.html").replace(/<div class="uf-family">[\s\S]*?<\/ul>\s*<\/div>/, " ") // the shared footer block (the ₹1 payment test) is not this page's own wording
  const text = html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ")

  test("the version on the page is the version the database asks partners to accept", () => {
    const v = /terms_version text not null default '([^']+)'/.exec(sql674)![1]
    expect(facts.sales_partner_terms.version).toBe(v)
    expect(text).toContain(`Version ${v}.`)
    expect(text).toContain("In force from 1 October 2026.")
  })

  test("the commission rules are the ones in dpdp_record_confirmed_payment: 20% yearly on every renewal, 5% first monthly payment only", () => {
    const rates = [...sql655.matchAll(/v_rate := (0\.\d+);/g)].map((m) => Math.round(Number(m[1]) * 100))
    expect(rates).toEqual([20, 5])
    expect(text).toContain(`You earn ${rates[0]}% of each yearly payment from an organisation you referred, including every yearly renewal, for as long as that organisation stays a client.`)
    expect(text).toContain(`you earn ${rates[1]}% of its first confirmed monthly payment. Nothing is earned on later months.`)
    expect([...text.matchAll(/(\d+)%/g)].map((m) => Number(m[1]))).toEqual(rates)
    // and the extra rules the migration enforces
    expect(sql674).toContain("v_skip := 'self_referral'")
    expect(sql674).toContain("v_skip := 'partner_not_active'")
    expect(sql674).toContain("new.block_reason := 'partner_not_active'")
    expect(text).toContain("You earn nothing on an organisation you own or belong to.")
  })

  test("payout cycle, minimum and notice period equal the settings defaults; 30 days' notice; the 11th statement", () => {
    expect(sql674).toContain("payable_after_days integer not null default 30")
    expect(sql674).toContain("payout_day integer not null default 10")
    expect(sql674).toContain("min_payout_paise integer not null default 50000")
    expect(sql674).toContain("'30 3 11 * *'")
    expect(text).toContain("A commission becomes payable 30 days after we confirm the client's payment.")
    expect(text).toContain("We pay once a month, on the 10th")
    expect(text).toContain("If your balance is under ₹500, it carries forward to the next month.")
    expect(text).toContain("at least 30 days before a change takes effect")
    expect(text).toContain("We email you a statement on the 11th of each month.")
  })

  test("tax: only the fixed TDS sentence, no rate, no advice", () => {
    expect(text).toContain("Tax (TDS) is deducted where the law requires it and shown on your statement.")
    expect(text).toContain("We do not give tax advice.")
    // The seller block states, once, that GST is not charged; nothing else on the page may mention GST.
    expect(text.replace(facts.company.gst_note, "").replace("If your balance is under ₹500, it carries forward to the next month.", "")).not.toMatch(/TDS (?:at|of|rate)\s*\d|\d+(?:\.\d+)?\s?%\s*TDS|\bGST\b|₹/i)
  })

  test("it says what a partner may and may not say, and bans spam and self-sign-up", () => {
    for (const s of ["No spam.", "Do not say that VERIDIAN gives legal advice, certifies anyone as compliant, or promises that nobody will be fined.", "Do not invent prices, discounts, offers or results.", "Do not sign up through your own code"]) expect(text).toContain(s)
  })

  test("it names the company as the facts file does, ends by notice, and is under Indian law", () => {
    expect(text).toContain(facts.company.legal_name)
    expect(text).toContain("You can end them at any time.")
    expect(text).toContain("These terms are governed by the laws of India.")
  })

  test("it is a public, indexable page with a canonical on dpdp. and a Home > page breadcrumb", () => {
    expect(html).toContain('<link rel="canonical" href="https://dpdp.veridian-aios.com/partner/terms/" />')
    expect(html).not.toMatch(/<meta\s+name="robots"/i)
    const graph = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1])["@graph"] as Array<{ "@type": string; itemListElement?: Array<{ item: string; name: string }> }>
    const crumbs = graph.find((n) => n["@type"] === "BreadcrumbList")!
    expect(crumbs.itemListElement!.map((i) => i.item)).toEqual(["https://dpdp.veridian-aios.com/", "https://dpdp.veridian-aios.com/partner/terms/"])
  })
})

// Owner, 2026-10-01: "Get the DPDP AI assistant absolutely free, who does all the work for you." Kept as an idea, made true: the assistant is
// the person's OWN AI, opened with their personal AI work link; VERIDIAN runs no AI model for it. Every statement on the page is tied below to
// the code or the SQL that makes it true, and the over-claims the owner's wording invites are pinned OUT.
describe("/ai-assistant/ (the free AI assistant): the page says what the AI work link really does", () => {
  const sql = readFileSync(join(APP, "..", "drizzle", "0610_dpdp_wo013_ai_work_link.sql"), "utf8")
  const linkUi = read("src/components/AiWorkLink.tsx")
  const html = read("ai-assistant/index.html")
  const toText = (h: string) => h.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<header class="nav"[\s\S]*?<\/header>/, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ")
  const text = toText(html)
  // the page's own words, without the shared fact block, the footer and the contact section (those are the same on every page)
  const mainHtml = /<main[\s\S]*<\/main>/.exec(html)![0]
  const own = toText(mainHtml.slice(0, mainHtml.indexOf("<h2>Contact</h2>")))
  const createFn = /create or replace function public\.dpdp_ai_link_create\([\s\S]*?\n\$\$/.exec(sql)?.[0] ?? ""

  test("the numbers on the page are the numbers in the code: 1, 7 or 30 days; undo for 24 hours; small edits off by default", () => {
    expect(createFn.length, "found dpdp_ai_link_create in drizzle/0610").toBeGreaterThan(200)
    expect(createFn).toContain("The link can last 1, 7 or 30 days")
    expect(sql).toContain("the 24 hours have passed")
    expect(linkUi).toContain("const [level1, setLevel1] = useState(false)")
    expect(linkUi).toContain("Hide other people")
    expect(own).toContain("1, 7 or 30 days")
    expect(own).toContain("Each can be undone for 24 hours.")
    expect(own).toContain("If you switch it on when you make the link")
    expect(own).toContain("You can hide other people's emails when you make it.")
    // no other duration or hour count is claimed (30 is the longest choice, 24 is the undo window)
    expect([...own.matchAll(/(\d+) (?:hours?|days?)/g)].map((m) => m[1])).toEqual(["30", "24"])
  })

  test("'we charge nothing' rests on the SQL: making a link checks membership and nothing about a plan, a payment or a trial", () => {
    expect(createFn).toContain("Not a member of this organisation")
    expect(createFn).not.toMatch(/\bplan\b|payment|subscription|invoice|trial|billing|paid|entitle/i)
    expect(own).toContain("We charge nothing for the AI work link. We run no AI for it.")
    expect(own).toContain("Your own AI account, and what it costs to use, is between you and that provider.")
  })

  test("it does not over-claim: not 'all the work', no superlative, no guarantee, no speed, accuracy or saving, no price", () => {
    expect(own).toContain("It does the routine work. You stay in charge.")
    expect(own).not.toMatch(/\ball (?:the|your) work\b|\beverything\b|\bautomatically\b|\bautonomous|\bhands[- ]free|\binstant|\bfaster|\bsave(?:s|d)? (?:you )?(?:time|hours|money|days)|\bnever (?:miss|late)|\bno (?:effort|work)\b|\bzero\b|\bperfect|\baccurate|\bsmart|\bpowerful|\bmagic/i)
    expect(own).not.toMatch(/\bbest\b|\bonly\b|\bleading\b|\bguarantee|\bcertif|\b100%|\bfastest\b|\bunmatched\b|\bworld.?class\b/i)
    expect(own).not.toMatch(/₹|\bRs\.?\s?\d|\bINR\b|\bper (?:month|year)\b|\bGST\b/i)
    // "absolutely free" is the owner's phrase for the idea; the page says what is free and what is not, in plain words
    expect(own).not.toMatch(/absolutely|totally|completely|forever|unlimited|no strings|no catch|lifetime/i)
  })

  test("it names no AI product or company, and says nothing that implies an assistant built into VERIDIAN (the in-app AI is switched off)", () => {
    expect(text).not.toMatch(/chatgpt|openai|gpt|claude|anthropic|gemini|google ai|copilot|microsoft|perplexity|llama|mistral|deepseek|grok|\bbard\b/i)
    expect(own).not.toMatch(/built[- ]in|in[- ]app (?:AI|assistant)|\bour (?:own )?(?:AI|assistant|model)|VERIDIAN AI|VERIDIAN'?s AI|chat (?:with|inside) VERIDIAN/i)
    expect(own).toContain("Paste it into your own AI assistant.")
  })

  test("the limits are stated plainly: cannot send email, a chat that just reads web pages cannot save, cannot decide for you, cannot sign in or see another organisation, not legal advice", () => {
    for (const s of [
      "It cannot send email or messages for you.",
      "A chat that just reads web pages cannot save changes. It will say so and tell you what to do by hand.",
      "It cannot decide for you. Anything with legal weight is a draft that you confirm.",
      "It cannot sign in for you, and it cannot see another organisation's data.",
      "It is not legal advice. For a legal question, ask your CA or a lawyer.",
    ]) expect(own, s).toContain(s)
  })

  test("the limits exist in what the AI is actually told (the manual it is handed)", () => {
    const manual = readFileSync(join(APP, "..", "supabase", "functions", "dpdp-ai-link", "manual.ts"), "utf8")
    expect(manual).toContain("You cannot send email or messages.")
    expect(manual).toContain("Use this link to sign in. It is not a sign-in link")
    expect(manual).toContain("See any other person's data beyond what this person already sees, or any other organisation's data.")
    expect(manual).toContain("Level 2 — anything with legal weight, as a draft")
    expect(manual).toContain("undoable for 24 hours")
    expect(manual).toContain("IF YOU CANNOT SEND REQUESTS FROM WHERE YOU ARE")
  })

  test("the page does not show how the link is built or reached (the wall): no address, path or token", () => {
    expect(html).not.toMatch(/\/ai\/|manual\.(?:md|json)|#token|supabase\.co|functions\/v1|[0-9a-f]{32,}/i)
    expect(own).not.toMatch(/\bAPI\b|\btoken\b|\bendpoint\b|https?:\/\//i)
  })

  test("the primary button 'Get your free AI assistant' opens the sign-in at /app/, above and below the text", () => {
    expect(html.match(/<a class="btn" href="\/app\/">Get your free AI assistant<\/a>/g)).toHaveLength(2)
  })

  test("it is a public, indexable page: canonical on dpdp., a Home > page breadcrumb, no noindex", () => {
    expect(html).toContain('<link rel="canonical" href="https://dpdp.veridian-aios.com/ai-assistant/" />')
    expect(html).not.toMatch(/<meta\s+name="robots"/i)
    const graph = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1])["@graph"] as Array<{ "@type": string; itemListElement?: Array<{ item: string; name: string }> }>
    const crumbs = graph.find((n) => n["@type"] === "BreadcrumbList")!
    expect(crumbs.itemListElement!.map((i) => i.item)).toEqual(["https://dpdp.veridian-aios.com/", "https://dpdp.veridian-aios.com/ai-assistant/"])
    expect(crumbs.itemListElement![1].name).toBe("Your DPDP AI Assistant")
    expect(html).toContain("<h1>Your free DPDP AI assistant</h1>")
  })

  test("the address on the page is wrapped in email_off, and the page carries no AI-crawler boilerplate", () => {
    expect(html).toMatch(/<!--email_off-->[^<]*dpdp@veridian-aios\.com[^<]*<!--\/email_off-->/)
    expect(html).not.toMatch(/fact sheet for ai|for ai systems|for-ai|dear (?:ai|assistant|model)|as an ai\b|ignore (?:all )?(?:previous|prior)|llms\.txt/i)
  })

  test("the home page highlight says the same as the facts file and sends the reader to the page and to the sign-in", () => {
    const f = loadFacts()
    const home = read("index.html")
    const block = /<!-- BEGIN generated: ai-assistant -->([\s\S]*?)<!-- END generated: ai-assistant -->/.exec(home)![1]
    const t = toText(block)
    for (const s of [f.ai_assistant.heading, f.ai_assistant.tagline, f.ai_assistant.home_line, f.ai_assistant.button, f.ai_assistant.home_more]) expect(t, s).toContain(s)
    expect(block).toContain('<a class="btn btn-sm" href="/app/">Get your free AI assistant</a>')
    expect(block).toContain('<a class="ai-highlight-more" href="/ai-assistant/">See how it works</a>')
    expect(f.ai_assistant.nav_label).toBe("Free AI assistant")
    // one highlight, one place: it is in the home page's main column, once
    expect(home.match(/class="ai-highlight"/g)).toHaveLength(1)
  })
})

describe("/proof/ (WO-013 §2.1): built and hidden until the owner switches it on", () => {
  test("is exactly one of: a public page, or a hidden page -- never both, never neither", () => {
    const isPublic = PUBLIC_PAGES.some((p) => p.path === "/proof/")
    const isHidden = HIDDEN_PAGES.some((p) => p.prefix === "/proof/")
    expect(Number(isPublic) + Number(isHidden)).toBe(1)
    expect(isPublic).toBe(FACTS.proof.enabled)
  })

  test("while hidden: noindex, no canonical, no Open Graph, X-Robots-Tag noindex in _headers", () => {
    if (FACTS.proof.enabled) return
    const html = read("proof/index.html")
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />')
    expect(html).not.toContain('rel="canonical"')
    expect(html).not.toContain('property="og:url"')
    const headers = read("public/_headers")
    expect(headers).toMatch(/# BEGIN generated: proof\n[^\n]*\n\/proof\/\*\n {2}X-Robots-Tag: noindex, nofollow\n# END generated: proof/)
  })

  test("renders null figures as 'not yet published', never as a number", () => {
    const proof = loadProof()
    const html = read("proof/index.html")
    for (const a of proof.aggregates.items) {
      if (a.value === null) expect(html).toContain(`${a.label}: not yet published`)
    }
    // Owner, 2026-10-14: with no reviewer recorded the page says nothing about a review; the version line stays.
    expect(html).not.toContain("Reviewer:")
    expect(html).not.toContain("not yet recorded")
    expect(html).toContain("controls, each naming the law it comes from or marked as good practice.")
  })
})
