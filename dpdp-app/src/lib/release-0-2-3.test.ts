/// <reference types="bun-types" />
// Release 0.2.3 (3 Dec 2026): owner ruling of 2 Dec 2026 on the decorative mark, the rupee sign in e-mails and the gentle words for removing data.
//   (a) every served HTML page, and every e-mail template, carries the Devanagari number 139 exactly once, in an aria-hidden element, with no Latin "139" beside it
//   (b) no mail says "Rs" / "Rs." / "INR " for money
//   (c) no signed-in screen or guide text says "erase"
// The Edge Function mail code is NOT in this repository's tree (it lives upstream under supabase/functions/). The mail checks below are real functions, proved on fixtures
// here, and they run over the real mail files whenever ../supabase/functions exists (as it does upstream, beside dpdp-app/).
import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { HIDDEN_PAGES, LEGAL_PAGES, MARK_139, MARK_139_TEXT, PRIVATE_PAGES, PUBLIC_PAGES } from "./public-surface.mjs"

const root = join(import.meta.dir, "..", "..")
const read = (rel: string) => readFileSync(join(root, rel), "utf8")
const DEVANAGARI_139 = "१३९"

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(join(root, dir))) {
    const rel = dir ? `${dir}/${n}` : n
    if (n === "node_modules" || n === "dist" || n === ".git") continue
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out)
    else out.push(rel)
  }
  return out
}

// ------------------------------------------------------------------ the checks (plain functions, so a planted break can be shown to fail)

/** Problems with the mark on one HTML document (a page, or the HTML part of an e-mail); empty when it is right. */
export function markProblemsHtml(html: string): string[] {
  const out: string[] = []
  const n = html.split(DEVANAGARI_139).length - 1
  if (n !== 1) out.push(`the Devanagari mark appears ${n} times, not once`)
  const el = /<([a-z0-9]+)\b([^>]*)>\s*१३९\s*<\/\1>/i.exec(html)
  if (!el) out.push("the mark is not alone in its own element")
  else {
    if (!/\saria-hidden="true"/.test(el[2])) out.push('the mark element is not aria-hidden="true"')
    if (!/\slang="hi"/.test(el[2])) out.push('the mark element has no lang="hi"')
    // GATES rule 7 adds "notranslate" beside "mark139", so the class list may carry it.
    if (!/\sclass="mark139(?:\s+notranslate)?"/.test(el[2])) out.push('the mark element is not class "mark139"')
    if (/\shref=|\stitle=/i.test(el[2])) out.push("the mark has a link or a tooltip")
  }
  if (/<a\b[^>]*>\s*(?:<[^>]+>\s*)*१३९/i.test(html)) out.push("the mark is inside a link")
  if (/>\s*139\s*</.test(html)) out.push('a Latin "139" element is on the page')
  if (/\b139\b\s*१|९\s*\b139\b/.test(html)) out.push('a Latin "139" sits next to the mark')
  return out
}

/** Problems with one plain-text mail part: the mark once, at the very end, and no Latin 139. */
export function markProblemsText(text: string): string[] {
  const out: string[] = []
  const n = text.split(DEVANAGARI_139).length - 1
  if (n !== 1) out.push(`the Devanagari mark appears ${n} times, not once`)
  else if (!text.startsWith(`${DEVANAGARI_139}\n`)) out.push("the mark is not at the top of the text part")
  if (/\b139\b/.test(text)) out.push('a Latin "139" is in the text part')
  return out
}

const RS_IN_MAIL = /\bRs\b\.?|\bINR\b ?/

/** Scan one source file's string literals and JSX text for the word erase. Matcher arrays (`m: [...]`, the raw server messages the guide recognises) and comments are not text a person reads. */
const ERASE = /\bera(?:se|sed|ses|sing|sure|sures)\b/i
export function eraseInUserText(source: string): string[] {
  const code = source.replace(/\bm:\s*\[[^\]]*\]/g, "m: []").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")
  const hits: string[] = []
  for (const m of code.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|>([^<>{}\n]+)</g)) {
    const t = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").replace(/\$\{[^}]*\}/g, " ")
    // a one-word lower-case literal ("erasure", "erased") is a wire value or a type key, not words a person reads
    if (ERASE.test(t) && (/\s/.test(t) || /^[A-Z]/.test(t))) hits.push(t.slice(0, 80))
  }
  return hits
}

// ------------------------------------------------------------------ (a) every served page

const sources = (list: readonly { source?: string | null }[]) => list.map((p) => p.source).filter((s): s is string => !!s)
const SERVED_HTML = [
  ...new Set([...sources(PUBLIC_PAGES), ...sources(HIDDEN_PAGES), ...sources(PRIVATE_PAGES), ...sources(LEGAL_PAGES), "public/404.html", "public/offline.html"]),
]
// Every other .html the app or the Pages project serves (the frozen /original/ copy included, audit of d7e077b): anything outside the drafts, the brand sheets, docs, the spec and the e2e folder.
const ALL_HTML = walk("").filter((f) => f.endsWith(".html") && !/^(drafts|brand|docs|spec|e2e)\//.test(f))
const DIST = existsSync(join(root, "dist")) ? walk("dist").filter((f) => f.endsWith(".html")) : []

describe("0.2.3 (a): the Devanagari mark on every page", () => {
  test("the constant is the Devanagari number, aria-hidden, lang hi, class mark139, with no Latin digits", () => {
    expect(MARK_139_TEXT).toBe(DEVANAGARI_139)
    expect(MARK_139).toContain('class="mark139 notranslate" lang="hi" translate="no" aria-hidden="true"')
    expect(MARK_139).toContain(`>${DEVANAGARI_139}</div>`)
    expect(MARK_139).not.toMatch(/>\s*139\s*</)
    expect(markProblemsHtml(`<body>${MARK_139}</body>`)).toEqual([])
  })

  test("every registered page, every other served .html and the built pages carry it exactly once, in an aria-hidden element, first in <body>", () => {
    const pages = [...new Set([...SERVED_HTML, ...ALL_HTML, ...DIST])]
    expect(pages.length).toBeGreaterThanOrEqual(23)
    for (const f of pages) {
      const html = read(f)
      expect(markProblemsHtml(html), f).toEqual([])
      const after = /<body\b[^>]*>\s*(?:<!--[\s\S]*?-->\s*)*([\s\S]{0,500})/i.exec(html)?.[1] ?? ""
      expect(after.startsWith(MARK_139), `${f}: first child of <body>`).toBe(true)
    }
  })

  test("the check functions reject the planted breaks", () => {
    const ok = `<body>${MARK_139}</body>`
    expect(markProblemsHtml(ok)).toEqual([])
    expect(markProblemsHtml(`<body></body>`).length).toBeGreaterThan(0)
    expect(markProblemsHtml(ok + ok).length).toBeGreaterThan(0)
    expect(markProblemsHtml(ok.replace(' aria-hidden="true"', "")).length).toBeGreaterThan(0)
    expect(markProblemsHtml(ok.replace("</div>", "</div><span>139</span>")).length).toBeGreaterThan(0)
    expect(markProblemsHtml(ok.replace(DEVANAGARI_139, `<a href="/x">${DEVANAGARI_139}</a>`)).length).toBeGreaterThan(0)
    // The mark sits at the TOP of a mail's text part (owner brief, 11 Dec 2026), so the top is what passes.
    expect(markProblemsText(`${DEVANAGARI_139}\n\nThank you.`)).toEqual([])
    expect(markProblemsText("Thank you.")).not.toEqual([])
    expect(markProblemsText(`Thank you.\n\n${DEVANAGARI_139}\n`)).not.toEqual([])
    expect(markProblemsText(`Thank you.\n139\n${DEVANAGARI_139}`)).not.toEqual([])
  })
})

// ------------------------------------------------------------------ e-mails (the Edge Function code is upstream, beside this folder)

const MAIL_FILES = existsSync(join(root, "..", "supabase", "functions"))
  ? walk("../supabase/functions").filter((f) => /\.(ts|tsx|mjs)$/.test(f) && !/\.test\./.test(f) && /mail|email|pay|invoice|remind|notify/i.test(f))
  : []

describe("0.2.3 (a, b): e-mails", () => {
  test("no mail says Rs, Rs. or INR (the check rejects them)", () => {
    expect(RS_IN_MAIL.test("Amount: Rs 999")).toBe(true)
    expect(RS_IN_MAIL.test("Amount: Rs. 999")).toBe(true)
    expect(RS_IN_MAIL.test("Amount: INR 999")).toBe(true)
    expect(RS_IN_MAIL.test("Amount: ₹999")).toBe(false)
    // A currency CODE stored in a database row ("INR") is data, not mail text, so a quoted "INR" literal is left out.
    for (const f of MAIL_FILES) expect(read(f).replace(/(["'])INR\1/g, ""), f).not.toMatch(RS_IN_MAIL)
  })

  // Every mail leaves through one of these calls, so the mark is added there, once (supabase/functions/_shared/mark139.ts).
  const SENDERS: Array<[string, RegExp]> = [
    ["../supabase/functions/_shared/mail-outbound.ts", /html: withMark139Html\(body\.html\), text: withMark139Text\(body\.text\)/],
    ["../supabase/functions/dpdp-inbound-mail/index.ts", /text: withMark139Text\(m\.text\)/],
  ]
  test("every way out of the platform adds the mark: resendPayload, the inbound replies and both auth-mail routes", () => {
    if (!MAIL_FILES.length) return // this folder on its own has no mail code (see the header)
    for (const [f, re] of SENDERS) expect(read(f), f).toMatch(re)
    // dpdp-auth-send-email is NOT in this tree (see the 0.2.5 changelog). It is a real gap, so a missing file FAILS this test with the
    // file name and the reason. It must never pass silently: a skipped check looks the same as a checked one in the test report.
    const authRoute = "../supabase/functions/dpdp-auth-send-email/handler.ts"
    expect(existsSync(join(root, authRoute)), `${authRoute} is missing: the sign-in mail route is not in this tree (it lives in FChecklist/compliance-tracker), so its 139 mark cannot be checked here`).toBe(true)
    expect(read(authRoute).match(/html: withMark139Html\(m\.html\)/g)?.length, `${authRoute}: expected 2 sign-in mails carrying the mark`).toBe(2)
    // every other direct Resend / Cloudflare send in the mail code goes through resendPayload
    for (const f of MAIL_FILES) {
      const s = read(f)
      if (/fetch\(\s*["'`]https:\/\/api\.resend\.com\/emails["'`]/.test(s) && !f.includes("dpdp-inbound-mail") && !f.includes("dpdp-auth-send-email")) expect(s, f).toContain("resendPayload(")
    }
  })
})

// ------------------------------------------------------------------ (c) no "erase" in what a person reads

const APP_USER_TEXT = walk("src").filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.|\.d\.ts$|icp-prove-mock\.ts$/.test(f))

describe("0.2.3 (c): gentle words for removing data", () => {
  test("no user-facing string in src says erase / erased / erasure", () => {
    expect(APP_USER_TEXT.length).toBeGreaterThan(50)
    for (const f of APP_USER_TEXT) expect(eraseInUserText(read(f)), f).toEqual([])
  })

  test("the screens use the legal pages' word, delete", () => {
    expect(read("src/components/MyData.tsx")).toContain("Delete my data")
    expect(read("src/components/ProvePanel.tsx")).toContain("What is to be deleted?")
    expect(read("public/privacy/index.html")).toContain("ask us to delete it")
  })

  test("the scan rejects planted breaks and ignores wire values", () => {
    expect(eraseInUserText('const x = { erasure: "Erase my data" }')).toEqual(["Erase my data"])
    expect(eraseInUserText("<p>Please erase it</p>")).toEqual(["Please erase it"])
    expect(eraseInUserText('aria-label="Erasures"')).toEqual(["Erasures"])
    expect(eraseInUserText('type K = "erasure" | "erased"')).toEqual([])
    expect(eraseInUserText('{ m: ["Say what is to be erased"], t: "A few words" }')).toEqual([])
  })
})
