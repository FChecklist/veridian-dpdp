/// <reference types="bun-types" />
// VERIDIAN DPDP -- the 139 mark on outbound e-mail.
//   Project: VERIDIAN DPDP   Version: 0.2.7   Change ID: unverified   Date: 2026-12-11   Release: S-B2
// Purpose: owner ruling (2 Dec 2026) says every e-mail carries the Devanagari number १३९ (a static symbol).
// The brief for S-B2 puts it at the TOP of each mail. These tests prove two things:
//   (1) the helper in supabase/functions/_shared/mark139.ts puts the mark at the top, once, and never stacks it;
//   (2) every function that calls the Resend API sends its mail through that helper, so none can skip it.
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { PUBLIC_PAGES, HIDDEN_PAGES, PRIVATE_PAGES, LEGAL_PAGES } from "./public-surface.mjs"

const FUNCTIONS = join(import.meta.dir, "..", "..", "..", "supabase", "functions")
const SHARED = join(FUNCTIONS, "_shared")

// The supabase helpers are loaded at run time, not with a static import: they use Deno-style ".ts" import paths,
// which this app's tsc rejects, and the app build must not pick them up. Bun runs them fine from this path.
type Outbound = { buildOutbound: (cls: string, subject: string, opts: object) => object; resendPayload: (to: string, out: object, body: { html: string; text: string }) => Record<string, unknown> }
type Mark = { MARK_139_TEXT: string; withMark139Html: (html: string) => string; withMark139Text: (text: string) => string }
const { buildOutbound, resendPayload } = (await import(join(SHARED, "mail-outbound.ts"))) as Outbound
const { MARK_139_TEXT, withMark139Html, withMark139Text } = (await import(join(SHARED, "mark139.ts"))) as Mark
// The exact mark markup the helper writes (taken from the helper so the test and the code cannot drift apart).
const MARK_139_HTML = withMark139Html("<p>x</p>").replace("<p>x</p>", "")

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules") continue
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

describe("139 mark helpers", () => {
  test("the mark is the Devanagari number 139 (U+0967 U+0969 U+096F)", () => {
    expect(MARK_139_TEXT).toBe("१३९")
    expect([...MARK_139_TEXT].map((c) => c.codePointAt(0)?.toString(16))).toEqual(["967", "969", "96f"])
  })

  test("HTML: the mark is the first child of <body>, and is added only once", () => {
    const once = withMark139Html("<!DOCTYPE html><html><body><p>Your receipt</p></body></html>")
    const markAt = once.indexOf('class="mark139 notranslate"')
    expect(markAt).toBeGreaterThan(once.indexOf("<body>"))
    expect(markAt).toBeLessThan(once.indexOf("<p>"))
    expect(once).toContain(`>${MARK_139_TEXT}</div>`)
    expect(withMark139Html(once)).toBe(once) // a retry must not stack a second mark
  })

  test("HTML with no <body> tag: the mark goes first", () => {
    const out = withMark139Html("<p>Hi</p>")
    expect(out.indexOf('class="mark139 notranslate"')).toBeLessThan(out.indexOf("<p>"))
  })

  // GATES rule 7 (owner): the mark must be lang="hi", translate="no" and class "notranslate" (and keep class "mark139").
  test("GATES rule 7: the mark carries lang hi, translate no, class notranslate, aria-hidden, and no Latin 139", () => {
    const h = withMark139Html("<p>x</p>")
    expect(h).toMatch(/<div class="[^"]*\bnotranslate\b[^"]*"/)
    expect(h).toMatch(/<div class="[^"]*\bmark139\b[^"]*"/)
    expect(h).toContain('lang="hi"')
    expect(h).toContain('translate="no"')
    expect(h).toContain('aria-hidden="true"')
    expect(h).not.toMatch(/>\s*139\s*</)
  })

  test("HTML: a mark already in the body (even with the classes in another order) is not doubled", () => {
    const body = `<html><body><p>Hi</p><div class="notranslate mark139" lang="hi" translate="no" aria-hidden="true">${MARK_139_TEXT}</div></body></html>`
    const out = withMark139Html(body)
    expect(out).toBe(body) // a retry on a marked body changes nothing
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })

  test("text: the mark is on the first line, then a blank line, and is added only once", () => {
    expect(withMark139Text("Hello")).toBe(`${MARK_139_TEXT}\n\nHello`)
    expect(withMark139Text(withMark139Text("Hello"))).toBe(`${MARK_139_TEXT}\n\nHello`)
  })

  test("an empty part stays empty (nothing to mark)", () => {
    expect(withMark139Html("")).toBe("")
    expect(withMark139Text("")).toBe("")
  })
})

describe("139 mark on outbound mail", () => {
  // S-B2 (0.2.5 follow-up): the mark must be the FIRST thing in every mail, not merely before the first paragraph.
  test("resendPayload puts the mark at the top of both the HTML and the text part", () => {
    const out = buildOutbound("monday", "Your receipt", {})
    const p = resendPayload("person@example.com", out, { html: "<html><body><p>Receipt</p></body></html>", text: "Receipt" })
    const html = String(p.html)
    const text = String(p.text)
    // The text part's very first characters are the mark.
    expect(text.startsWith(`${MARK_139_TEXT}\n`)).toBe(true)
    // In the HTML part the mark is the first element after <body>: nothing sits between the two.
    expect(html).toMatch(/<body[^>]*>\s*<div class="mark139 notranslate"[^>]*>१३९<\/div>\s*<p>Receipt<\/p>/)
  })

  test("a mail body with no <body> tag still starts with the mark", () => {
    const out = buildOutbound("monday", "Fragment", {})
    const p = resendPayload("person@example.com", out, { html: "<p>Fragment</p>", text: "Fragment" })
    expect(String(p.html).startsWith('<div class="mark139 notranslate"')).toBe(true)
  })

  test("no template hand-places the mark (it is only ever added by the helper, at the top)", () => {
    // A template that writes class="mark139" itself could put it at the bottom. Only the helper module may write it.
    const offenders = walk(FUNCTIONS)
      .filter((f) => f.endsWith(".ts") && !/\.test\.ts$/.test(f) && !f.endsWith(join("_shared", "mark139.ts")))
      .filter((f) => readFileSync(f, "utf8").includes('class="mark139'))
      .map((f) => f.slice(FUNCTIONS.length + 1).replace(/\\/g, "/"))
    expect(offenders).toEqual([])
  })

  // 0.2.6: the scan also covers scripts/ (the placement test send used to be missed, because only supabase/functions was read).
  // The list is pinned EXACTLY, not counted: a new sender cannot appear unnoticed, because whoever adds one must add its path here,
  // and the test then checks that it marks its mail. Paths are relative to the repo root.
  const REPO = join(import.meta.dir, "..", "..", "..")
  const EXPECTED_SENDERS = [
    "scripts/dpdp-inbox-placement.ts",
    "supabase/functions/_shared/billing-mail.ts", // receipts and reminders
    "supabase/functions/dpdp-ai-link/index.ts",
    "supabase/functions/dpdp-auth-send-email/handler.ts", // sign-in mail; only present when the CI fixture step copies it in (see dpdp-app-ci.yml)
    "supabase/functions/dpdp-audit-lifecycle/index.ts",
    "supabase/functions/dpdp-invoice-email/index.ts",
    "supabase/functions/dpdp-inbound-mail/index.ts", // inbound replies, marked with withMark139Text
    "supabase/functions/dpdp-monday-email/index.ts",
    "supabase/functions/dpdp-partner-email/index.ts",
  ]
  test("every file that calls the Resend send API marks its mail (via resendPayload or withMark139 helpers); the list of senders is pinned", () => {
    const senders = [walk(FUNCTIONS), walk(join(REPO, "scripts"))]
      .flat()
      .filter((f) => /\.(ts|mjs)$/.test(f) && !/\.test\.ts$/.test(f))
      .filter((f) => /https:\/\/api\.resend\.com\/emails["'`]/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(REPO.length + 1).replace(/\\/g, "/"))
      .sort()
    expect(senders).toEqual([...EXPECTED_SENDERS].sort())
    for (const rel of senders) {
      const src = readFileSync(join(REPO, rel), "utf8")
      expect(/resendPayload\(|withMark139Text\(|withMark139Html\(/.test(src), rel).toBe(true)
    }
    // The placement test send must add the mark to BOTH parts, not just one.
    const placement = readFileSync(join(REPO, "scripts", "dpdp-inbox-placement.ts"), "utf8")
    expect(placement).toContain("withMark139Html(o.rendered.html)")
    expect(placement).toContain("withMark139Text(o.rendered.text)")
  })

  // Audit 12 Dec (Audit A, major): GATES rule 7 says the mark carries lang="hi", translate="no" and class "notranslate" on EVERY
  // page too, not only in e-mail. Each page's own mark is checked here so a regenerated page cannot drop the attributes.
  test("every served page carries exactly one 139 mark, which passes the shared checker (text, attributes, aria-hidden, first in body)", () => {
    // "Served page" = every page listed in public-surface.mjs (public, hidden, private and legal lists) that has a source file.
    // Drafts and design specs are not listed, so they are not site pages.
    const APP = join(import.meta.dir, "..", "..")
    const listed = [...PUBLIC_PAGES, ...HIDDEN_PAGES, ...PRIVATE_PAGES, ...LEGAL_PAGES].filter((p) => p.source !== null)
    // A floor, so an empty or broken list cannot pass: the home page must be in it.
    expect(listed.map((p) => p.source)).toContain("index.html")
    expect(listed.map((p) => p.source)).toContain("public/terms/index.html")
    for (const p of listed) {
      const src = readFileSync(join(APP, p.source as string), "utf8")
      expect(markProblems(src), String(p.source)).toEqual([])
    }
  })
})

// GATES rule 7 proof (13 Dec 2026). The mark must be ONLY the Devanagari number, first in body, with the right attributes,
// and in no translation or dictionary file. markProblems is the ONE checker: the served-page test uses it, and the plant tests
// prove it catches planted violations, so the check cannot pass by accident.
describe("GATES rule 7: plant proof and dictionary check", () => {
  test("the checker passes the real mark on a body", () => {
    expect(markProblems('<html><body class="x">' + MARK_139_HTML + "<p>x</p></body></html>")).toEqual([])
  })
  test("planted: a Latin 139 is caught", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML.replace(MARK_139_TEXT, "139")}</body></html>`)).toContain("text is not the Devanagari mark")
  })
  test("planted: Arabic-Indic digits (another script) are caught", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML.replace(MARK_139_TEXT, "\u0661\u0663\u0669")}</body></html>`)).toContain("text is not the Devanagari mark")
  })
  test("planted: a wrong lang attribute is caught", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML.replace('lang="hi"', 'lang="en"')}</body></html>`)).toContain("attributes")
  })
  test("planted: the mark after another element (not first in body) is caught", () => {
    expect(markProblems(`<html><body><p>x</p>${MARK_139_HTML}</body></html>`)).toContain("not first in body")
  })
  test("planted: two marks on one page are caught", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML}${MARK_139_HTML}</body></html>`)).toContain("not exactly one mark")
  })
  test("planted: a second mark written as a span with single quotes is caught", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML}<span class='mark139'>${MARK_139_TEXT}</span></body></html>`)).toContain("not exactly one mark")
  })
  test("planted: lang=\"hi\" inside another attribute's value does not count as the lang attribute", () => {
    const fake = `<div title='x lang="hi"' class="notranslate mark139" translate="no" aria-hidden="true">${MARK_139_TEXT}</div>`
    expect(markProblems(`<html><body>${fake}</body></html>`)).toContain("attributes")
  })
  test("planted: no mark at all is caught", () => {
    expect(markProblems("<html><body><p>x</p></body></html>")).toEqual(["no mark"])
  })
  test("the mark text appears in no translation or dictionary file", () => {
    const APP = join(import.meta.dir, "..", "..")
    const files = walk(APP).filter((f) => !/[\\/](node_modules|dist)[\\/]/.test(f))
    const dictionaryLike = files.filter((f) => /dict|transl|i18n|locale|glossar|lexic/i.test(f))
    const dataFiles = files.filter((f) => /[\\/]data[\\/]/.test(f))
    expect(dictionaryLike).toEqual([])
    for (const f of dataFiles) expect(readFileSync(f, "utf8").includes(MARK_139_TEXT), f).toBe(false)
  })
})

// The one checker for the 139 mark on a page or a body. Returns the problems found; an empty array means clean.
// Plain English: any element whose class list has mark139 (any tag, any quote style) is a mark. Exactly one must exist,
// its text is the Devanagari number only, its attributes are right (parsed as attributes, not as text), and it is the
// first thing in <body> (only whitespace before it). A fragment with no <body> must start with the mark.
function markProblems(html: string): string[] {
  const problems: string[] = []
  const found: { index: number; attrs: Map<string, string>; text: string }[] = []
  for (const m of html.matchAll(/<[a-zA-Z][^>]*>/g)) {
    const attrs = parseAttrs(m[0])
    if (!(attrs.get("class") ?? "").split(/\s+/).includes("mark139")) continue
    const index = m.index ?? 0
    const text = html.slice(index + m[0].length).split("<")[0] ?? ""
    found.push({ index, attrs, text })
  }
  if (found.length === 0) return ["no mark"]
  if (found.length !== 1) problems.push("not exactly one mark")
  for (const f of found) {
    const classes = (f.attrs.get("class") ?? "").split(/\s+/)
    const ok = f.attrs.get("lang") === "hi" && f.attrs.get("translate") === "no" && f.attrs.get("aria-hidden") === "true" && classes.includes("notranslate")
    if (!ok) problems.push("attributes")
    if (f.text !== MARK_139_TEXT) problems.push("text is not the Devanagari mark")
  }
  const body = /<body[^>]*>\s*/i.exec(html)
  const expectAt = body ? body.index + body[0].length : 0
  const first = found[0]
  if (first && first.index !== expectAt) problems.push("not first in body")
  return problems
}

// Parses the attributes of one open tag. A quoted value is consumed whole, so text inside another value never counts as an attribute.
function parseAttrs(tag: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of tag.matchAll(/\s([a-zA-Z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const name = (m[1] ?? "").toLowerCase()
    if (!out.has(name)) out.set(name, m[2] ?? m[3] ?? "")
  }
  return out
}
