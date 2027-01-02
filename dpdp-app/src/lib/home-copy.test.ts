/// <reference types="bun-types" />
// The firm-first home page (owner order, 24 Nov 2026): the copy module, the committed page and the plain-English rules.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { HERO_TITLE, HOME_COPY, TAGLINE, applyHome, renderHome } from "./home-copy.mjs"
import { ORG_DIRECT_ENABLED } from "./org-direct.mjs"

const APP = resolve(import.meta.dir, "../..")
const html = readFileSync(join(APP, "index.html"), "utf8")
const mainMatch = /<main class="chooser">([\s\S]*?)<\/main>/.exec(html)
if (!mainMatch || !mainMatch[1].trim()) throw new Error('index.html must contain a non-empty <main class="chooser"> ... </main>: the markers are missing or the body is empty')
const main = mainMatch[1]

// Text a person reads in the home page body, with the generated blocks (their copy is the owner-approved facts file) split off.
const GENERATED = /<!-- BEGIN generated: (?:ai-assistant|facts) -->[\s\S]*?<!-- END generated: (?:ai-assistant|facts) -->/g
const ownText = (s: string) => s.replace(GENERATED, " ").replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()
// The three owner-approved points come from data/veridian-facts.yaml and say "your" in the owner's own words; they are allow-listed by exact text.
// The owner also chose a hero title that says "your": that exact line, and no other, is allowed.
const ALLOWED_TECHNICAL = [
  HERO_TITLE,
  "People change, but your liability does not. When people leave, what they knew about your data leaves with them.",
]
const words = (s: string) => ALLOWED_TECHNICAL.reduce((t, a) => t.replace(a, " "), s)

describe("the committed home page is generated from the copy module", () => {
  test("index.html equals applyHome(index.html): run `node scripts/generate-home.mjs` after editing src/lib/home-copy.mjs", () => {
    expect(applyHome(html)).toBe(html)
  })

  test("applyHome refuses a page without the markers", () => {
    expect(() => applyHome("<main></main>")).toThrow()
  })
})

describe("the standard sentences", () => {
  test("the firms hero (owner order, 28 Nov 2026): short headline, subline, a firm-first second line", () => {
    // The owner's hero title lives in ONE constant, so it is not repeated here as a literal.
    expect(HERO_TITLE.trim().length).toBeGreaterThan(0)
    expect(HOME_COPY.h1).toBe(HERO_TITLE)
    expect(main).toContain(`<h1 class="chooser-title">${HERO_TITLE}</h1>`)
    expect(TAGLINE).toBe("Discover, Decide, Do")
    expect(main).toContain(`<span class="hm-eyebrow">${TAGLINE}</span>`)
    expect(HOME_COPY.lead).toBe("DPDP is more than an IT job. It is regular data hygiene, kept up by a process that stands apart from the IT team. Clients can ask their CA / CS / auditor / lawyer firm about it.")
    expect(HOME_COPY.lead2).toBe("VERIDIAN gives the firm a simple routine for each client: Discover, Decide, Do, with a dated record at every step.")
    for (const s of [HOME_COPY.h1, HOME_COPY.lead, HOME_COPY.lead2]) expect(ownText(main)).toContain(s)
  })

  test("the home page names all four kinds of firm (owner, 25 Dec 2026)", () => {
    expect(JSON.stringify(HOME_COPY)).toContain("CA / CS / auditor / lawyer")
  })

  test("the firm-language sections are on the page, in order, between Discover/Decide/Do and the 3 steps", () => {
    const t = ownText(main)
    expect(HOME_COPY.whyTitle).toBe("How CA / CS / auditor / lawyer firms can help clients to Discover. Decide. Do.")
    expect(HOME_COPY.evolveTitle).toBe("How it can evolve a practice and add another service")
    expect(HOME_COPY.why).toHaveLength(5)
    expect(HOME_COPY.evolve).toHaveLength(5)
    const at = [HOME_COPY.wordsTitle, HOME_COPY.whyTitle, HOME_COPY.evolveTitle, HOME_COPY.stepsTitle].map((x) => t.indexOf(x))
    expect(at.every((n) => n >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const x of [...HOME_COPY.why, ...HOME_COPY.evolve]) expect(t).toContain(x.text)
  })

  test("only true product claims in the firm sections: no white-label, no fee amount, no commission, no certification promise", () => {
    const sections = JSON.stringify([HOME_COPY.why, HOME_COPY.evolve, HOME_COPY.whyLead, HOME_COPY.evolveLead])
    expect(sections).not.toMatch(/white.?label|commission|certif|guarantee|₹|\bRs\b|\d/i)
  })

  test("gentle wording: no claim that a firm is needed or that a client cannot confirm its own work", () => {
    expect(JSON.stringify(HOME_COPY)).not.toMatch(/will be needed|cannot vouch|needs someone outside|needs an independent|already the trusted/i)
  })

  test("Discover, Decide, Do with their one-line meanings, in this order", () => {
    expect(HOME_COPY.words).toEqual([
      { word: "Discover", meaning: "What data there is, where it is, and with whom." },
      { word: "Decide", meaning: "What to do, when to do it, and who will do it." },
      { word: "Do", meaning: "Confirm that it is done." },
    ])
    const list = /<ol class="hm-words">([\s\S]*?)<\/ol>/.exec(main)![1]
    const items = [...list.matchAll(/<b>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map((m) => ({ word: m[1], meaning: m[2] }))
    expect(items).toEqual(HOME_COPY.words)
  })

  test("the weekly-not-one-time message and the Accountant Partner line", () => {
    expect(ownText(main)).toContain("It is not a one-time job. It is weekly work.")
    // the weekly body and the three steps are the owner's own words (order of 25 Nov 2026); pinned so a later edit cannot slip in a promise
    expect(ownText(main)).toContain("Discover, Decide and Do come round every week. Like the books and the accounts, data needs regular hygiene. IT cannot do it alone. A system that stands apart from the IT team keeps it going. VERIDIAN is that system. It is built for the firm, and the firm brings it to the client.")
    expect(ownText(main)).toContain("A Firm or an Accountant Partner signs in with an e-mail. No password. Where a client already trusts the firm, the first talk may be easier.")
    expect(ownText(main)).toContain("Each client is added by name, and the firm follows each one in one place.")
    expect(ownText(main)).toContain("Each step leaves a dated record. VERIDIAN stands for VERy INDIAN, and it helps the firm step by step.")
    expect(ownText(main)).toContain("Accountant Partners remind clients and follow up every week. A professional confirms every sign-off and every legal point.")
  })

  test("how it works in 3 steps, numbered 1 to 3 by an ordered list", () => {
    const list = /<ol class="hm-arrows">([\s\S]*?)<\/ol>/.exec(main)![1]
    expect([...list.matchAll(/<li>/g)]).toHaveLength(3)
    expect(ownText(main)).toContain("How it works in 3 steps")
  })

  test("two hero buttons: Add DPDP to your existing practice (/dpdp-firm/) and See how it works (#how); and a plain notice line with the Terms link", () => {
    expect(main).toContain('<a class="btn hm-cta-btn" href="/dpdp-firm/">Add DPDP to your existing practice</a> <a class="hm-cta2" href="#how">See how it works</a>')
    expect(main).not.toContain('href="/partner/"')
    expect(main).toContain('<p class="hm-cta-note">For a CA / CS / auditor / lawyer firm.</p>')
    expect(main).toContain('<a href="/app/">Already registered? Sign in</a>')
    expect(main).toContain('id="how"')
    expect(main).toContain('<p class="hm-notice">By continuing you accept the <a href="/terms/">Terms of Service</a>.</p>')
  })
})

describe("plain-English rules", () => {
  test("no 'my' or 'your' anywhere in the page body outside the allow-listed owner-approved fact text and the generated blocks", () => {
    const t = words(ownText(main)).split("Add DPDP to your existing practice").join(" ")
    expect(t.match(/\b(my|your|yours)\b/gi) ?? []).toEqual([])
  })

  // The WHOLE page: header, nav, chat, footer, generated blocks. Only visible text counts (no tags, attributes, scripts, styles or comments).
  // Allow-listed by exact text: the owner-approved lines that come from data/veridian-facts.yaml and data/claims-register.yaml, not from this page.
  const WHOLE_PAGE_ALLOWED = [
    ...ALLOWED_TECHNICAL,
    "Add DPDP to your existing practice", // owner's own button wording, 2 Jan 2027
    "Your free DPDP AI assistant",
    "Open your personal link in your own AI. It reads your controls and drafts the updates. You confirm them.",
    "Get your free AI assistant",
    "It is not a law firm, does not certify (no DPDP certification exists in India), does not guarantee compliance, and does not keep your compliance documents (it keeps a fingerprint of each; payment proofs you upload are the one exception).",
    "Copy this link and paste in your AI to work.",
  ]
  const visibleText = (s: string) => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, "\n").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ")
  const wholePageHits = (s: string) => WHOLE_PAGE_ALLOWED.reduce((t, a) => t.split(a).join(" "), visibleText(s)).match(/\b(my|mine|your|yours)\b/gi) ?? []

  test("no my, mine, your or yours anywhere in the visible text of the whole index.html (only the owner-approved facts lines are allowed)", () => {
    expect(wholePageHits(html)).toEqual([])
  })

  test("the whole-page rule is real: a planted word in the header, the footer or an attribute-free line is found, a tag attribute is not", () => {
    expect(wholePageHits("<header>Sign in to mine</header>")).toEqual(["mine"])
    expect(wholePageHits("<footer>Contact yours truly</footer>")).toEqual(["yours"])
    expect(wholePageHits('<a title="your" href="/x">Go</a>')).toEqual([])
  })

  test("the rule is real: a planted 'your' is found", () => {
    expect(words("Open your account").match(/\b(my|your|yours)\b/gi)).toEqual(["your"])
  })

  test("no tick box, no form control at all, in the generated copy or the page body", () => {
    expect(renderHome()).not.toMatch(/<input|type="checkbox"|role="checkbox"|<form|<select|<textarea/i)
    expect(main).not.toMatch(/type="checkbox"|role="checkbox"/i)
  })

  test("no penalty amount, section number or deadline is printed: the penalty claim is 'Penalties are high.' and nothing more", () => {
    const own = ownText(renderHome())
    expect(own).not.toMatch(/₹|\bRs\.?\s?\d|crore|\blakh\b|\bsection\s+\d|\b\d+\s*%/i)
    expect(own).not.toMatch(/deadline|within \d+ (days|hours)/i)
  })

  test("every sentence of the copy module is short (22 words or fewer)", () => {
    const strings: string[] = []
    const walk = (v: unknown) => { if (typeof v === "string") strings.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") Object.values(v).forEach(walk) }
    walk(HOME_COPY)
    for (const str of strings) for (const sentence of str.split(/(?<=[.!?])\s+/)) expect(sentence.split(/\s+/).length, sentence).toBeLessThanOrEqual(22)
  })

  test("no banned claim word from the claims register in the generated copy", () => {
    for (const w of ["best", "only", "guarantee", "guaranteed", "certified", "leading", "unmatched", "fastest"]) {
      expect(new RegExp(`\\b${w}\\b`, "i").test(ownText(renderHome())), w).toBe(false)
    }
  })

  test("'host' is not used; the word is 'co-organizer'", () => {
    expect(ownText(main)).not.toMatch(/\bhost\b/i)
  })

  test("the removed commission promise is gone: no Moneypenny credits or weekly plan on the page or in the copy", () => {
    expect(JSON.stringify(HOME_COPY)).not.toMatch(/moneypenny|commission|weekly plan/i)
    expect(html).not.toMatch(/Moneypenny credits|weekly plan/i)
  })

  test("renderHome prints the organisation door only when the switch is passed in as true; applyHome follows it too", () => {
    const door = '<a class="choice" href="/dpdp-institution/"><span>For organisations</span> <strong>Company · School · NGO</strong> <i>Doing it for ourselves →</i></a>'
    expect(renderHome(HOME_COPY, true)).toContain(door)
    expect(renderHome(HOME_COPY, false)).not.toContain("dpdp-institution")
    expect(renderHome(HOME_COPY, false)).not.toContain("For organisations")
    expect(renderHome()).toBe(renderHome(HOME_COPY, ORG_DIRECT_ENABLED))
    expect(applyHome(html, HOME_COPY, true)).toContain(door)
    expect(applyHome(html, HOME_COPY, ORG_DIRECT_ENABLED)).toBe(html)
  })

  test("the organisation door is not on the home page while the switch is off", () => {
    expect(main).not.toContain("dpdp-institution")
    expect(ownText(main)).not.toContain("For organisations")
  })
})

describe("no exact date in the home copy", () => {
  const DATE = /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/i
  const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [])
  test("the guard catches planted dates", () => {
    expect(DATE.test("until 13 May 2027")).toBe(true)
    expect(DATE.test("until 13/05/2027")).toBe(true)
    expect(DATE.test("until May 2027")).toBe(false)
  })
  test("HOME_COPY has no day-level date, and the strip prints no legal date at all", () => {
    for (const s of strings(HOME_COPY)) expect(DATE.test(s), s).toBe(false)
    expect(strings(HOME_COPY).join(" ")).not.toContain("SPDI Rules 2011 apply until")
    expect(ownText(main)).not.toContain("apply until")
  })
})
