/// <reference types="bun-types" />
// VERIDIAN DPDP -- the 139 mark on outbound e-mail.
//   Project: VERIDIAN DPDP   Version: 0.2.11   Change ID: unverified   Date: 2026-12-12   Release: S-B2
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
    // The one mark is rewritten to the canonical markup at the top; no second copy is added.
    const out = withMark139Html(body)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
    expect(out.indexOf('class="mark139 notranslate"')).toBeGreaterThanOrEqual(0)
    expect(out.indexOf('class="mark139 notranslate"')).toBeLessThan(out.indexOf("<p>Hi</p>"))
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

describe("139 mark placement (audit A on 92a86ee: a misplaced mark was left in place)", () => {
  test("a mark at the bottom of the body is moved to the top, and not doubled", () => {
    const body = `<html><body><p>Hi</p><div class="mark139 notranslate" lang="hi" translate="no" aria-hidden="true">${MARK_139_TEXT}</div></body></html>`
    const out = withMark139Html(body)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
    expect(out.indexOf(`>${MARK_139_TEXT}</div>`)).toBeGreaterThanOrEqual(0)
    expect(out.indexOf(`>${MARK_139_TEXT}</div>`)).toBeLessThan(out.indexOf("<p>Hi</p>"))
    expect(out.indexOf("<body>")).toBeLessThan(out.indexOf('class="mark139'))
  })
  test("a misplaced mark written with single quotes is moved too, not doubled", () => {
    const out = withMark139Html(`<html><body><p>Hi</p><div class='mark139 notranslate' lang="hi" translate="no" aria-hidden="true">${MARK_139_TEXT}</div></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("a mark with a child element is stripped whole: an outbound mail never ships two marks", () => {
    const out = withMark139Html(`<html><body><p>Hi</p><div class="mark139"><span>${MARK_139_TEXT}</span></div></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("a second mark with an unquoted class is stripped (no double mark)", () => {
    const out = withMark139Html(`<html><body><p>Hi</p><span class=mark139>${MARK_139_TEXT}</span></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("a mark with no space before its class attribute is stripped", () => {
    const out = withMark139Html(`<html><body><p>Hi</p><span id="x"class="mark139">${MARK_139_TEXT}</span></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("a class that only contains a similar word (x-mark139) is not a mark and is left alone", () => {
    const out = withMark139Html(`<html><body><p class="x-mark139">Hi</p></body></html>`)
    expect(out).toContain('<p class="x-mark139">Hi</p>')
  })
  test("a > inside a quoted attribute value does not hide a second mark", () => {
    const out = withMark139Html(`<html><body><p>Hi</p><a title="a>b" class="mark139">${MARK_139_TEXT}</a></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("a mark that nests a same-name tag is removed whole (no stray close tag)", () => {
    const out = withMark139Html(`<html><body><p>Hi</p><div class="mark139"><div>${MARK_139_TEXT}</div></div></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
    // The one correct mark at the top carries its own </div>; the removed mark must not leave another.
    expect(out.split("</div>").length - 1).toBe(1)
  })
  test("a mark with no close tag is removed with its text: exactly one mark is left (the correct one)", () => {
    const out = withMark139Html(`<html><body><span class="mark139">${MARK_139_TEXT}</body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("the body, html and head are never removed, even if they carry the class", () => {
    const out = withMark139Html(`<html><body class="mark139"><p>Hi</p></body></html>`)
    expect(out).toContain("<p>Hi</p>")
    expect(out).toContain("</body>")
  })
  test("a </div> inside a quoted attribute of another tag does not close the mark early", () => {
    const out = withMark139Html(`<html><body><div class="mark139" lang="hi">${MARK_139_TEXT}<span title="</div>">x</span></div><p>Hi</p></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
    expect(out).toContain("<p>Hi</p>")
  })
  test("a self-closing mark tag is removed alone: no close tag is searched for, and the text after it is kept", () => {
    const out = withMark139Html(`<html><body><div class="mark139"/><p>Hi</p></body></html>`)
    expect(out).not.toContain('<div class="mark139"/>')
    expect(out).toContain("<p>Hi</p>")
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("a mark inside an HTML comment is inert: left alone, and not counted as a mark", () => {
    const comment = `<!-- <div class="mark139" lang="hi">${MARK_139_TEXT}</div> -->`
    const out = withMark139Html(`<html><body>${comment}<p>Hi</p></body></html>`)
    expect(out).toContain(comment)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(2) // the top mark, plus the one inside the comment, which is left as it was
  })
  test("a commented-out <body> is not the body: the mark goes in the real body, and retries do not stack", () => {
    const html = `<html><!-- <body> --><body><p>x</p></body></html>`
    const once = withMark139Html(html)
    expect(once.indexOf('<body><div class="mark139')).toBeGreaterThanOrEqual(0)
    expect(withMark139Html(withMark139Html(once))).toBe(once)
    expect(once.split(MARK_139_TEXT).length - 1).toBe(1)
  })
  test("a second call changes nothing (idempotent)", () => {
    const once = withMark139Html("<html><body><p>Hi</p></body></html>")
    expect(withMark139Html(once)).toBe(once)
  })
  test("a fragment with a misplaced mark has the mark first, once", () => {
    const out = withMark139Html(`<p>Hi</p><div class="mark139" lang="hi">${MARK_139_TEXT}</div>`)
    expect(out.startsWith('<div class="mark139 notranslate"')).toBe(true)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(1)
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
      .filter((f) => /class=["']mark139/.test(readFileSync(f, "utf8")))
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
  test("gap: an unquoted class on a second mark is counted", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML}<span class=mark139>x</span></body></html>`)).toContain("not exactly one mark")
  })
  test("gap: no whitespace before an attribute (id=\"x\"class=...) is still read", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML}<span id="x"class="mark139">x</span></body></html>`)).toContain("not exactly one mark")
  })
  test("gap: a > inside an earlier quoted value does not hide a second mark", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML}<a title="a>b" class="mark139">x</a></body></html>`)).toContain("not exactly one mark")
  })
  test("gap: odd spacing and attribute order on the real mark is valid", () => {
    const odd = `<html><body>\n  <div  lang="hi"  class = 'notranslate mark139'   translate=no aria-hidden="true" >${MARK_139_TEXT}</div>\n<p>x</p></body></html>`
    expect(markProblems(odd)).toEqual([])
  })
  test("gap: a Latin 139 typed after the mark text is caught", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML.replace(`>${MARK_139_TEXT}</div>`, `>${MARK_139_TEXT}139</div>`)}</body></html>`)).toContain("text is not the Devanagari mark")
  })
  test("gap: a child element holding 139 inside the mark is caught", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML.replace(`>${MARK_139_TEXT}</div>`, `>${MARK_139_TEXT}<span>139</span></div>`)}</body></html>`)).toContain("text is not the Devanagari mark")
  })
  test("gap: a mark inside an HTML comment is not counted", () => {
    expect(markProblems(`<html><body>${MARK_139_HTML}<!-- ${MARK_139_HTML} --></body></html>`)).toEqual([])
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
// Plain English: every element whose class list has the token mark139 is a mark (any quote style, unquoted values, any
// spacing, any attribute order). Exactly one must exist. Its attributes must be lang="hi", translate="no", aria-hidden="true"
// and class notranslate. Its content must be exactly the Devanagari number, with no child element and no Latin digits after it.
// It must be the first thing in <body> (only whitespace before it). A fragment with no <body> must start with the mark.
type Tag = { name: string; attrs: Map<string, string>; start: number; end: number; closing: boolean }

// One robust tokenizer for start and end tags. Comments and the content of script and style are skipped, so a mark
// hidden in them is not counted. Attribute values are read whole (quoted, or unquoted up to whitespace or >).
function tokenizeTags(html: string): Tag[] {
  const tags: Tag[] = []
  let i = 0
  while (i < html.length) {
    const lt = html.indexOf("<", i)
    if (lt < 0) break
    if (html.startsWith("<!--", lt)) {
      const endC = html.indexOf("-->", lt + 4)
      i = endC < 0 ? html.length : endC + 3
      continue
    }
    const closing = html[lt + 1] === "/"
    const nameStart = lt + (closing ? 2 : 1)
    const nm = /^[A-Za-z][^\s/>]*/.exec(html.slice(nameStart, nameStart + 64))
    if (!nm) {
      i = lt + 1
      continue
    }
    const name = nm[0].toLowerCase()
    let p = nameStart + nm[0].length
    const attrs = new Map<string, string>()
    // Read attributes until the closing >. Whitespace and "/" may separate them, but are not required.
    while (p < html.length && html[p] !== ">") {
      if (/[\s/]/.test(html[p] as string)) {
        p++
        continue
      }
      const an = /^[^\s/>="']+/.exec(html.slice(p))
      if (!an) {
        p++
        continue
      }
      const attrName = an[0].toLowerCase()
      p += an[0].length
      let q = p
      while (q < html.length && /\s/.test(html[q] as string)) q++
      let value = ""
      if (html[q] === "=") {
        q++
        while (q < html.length && /\s/.test(html[q] as string)) q++
        const ch = html[q]
        if (ch === '"' || ch === "'") {
          const close = html.indexOf(ch, q + 1)
          const stop = close < 0 ? html.length : close
          value = html.slice(q + 1, stop)
          p = close < 0 ? html.length : close + 1
        } else {
          const um = /^[^\s>]*/.exec(html.slice(q))
          value = um ? um[0] : ""
          p = q + value.length
        }
      }
      if (!attrs.has(attrName)) attrs.set(attrName, value)
    }
    const end = p < html.length ? p + 1 : html.length
    tags.push({ name, attrs, start: lt, end, closing })
    i = end
    // Skip the raw content of script and style: a mark inside it is not a page element.
    if (!closing && (name === "script" || name === "style")) {
      const close = html.toLowerCase().indexOf(`</${name}`, end)
      i = close < 0 ? html.length : close
    }
  }
  return tags
}

function markProblems(html: string): string[] {
  const problems: string[] = []
  const tags = tokenizeTags(html)
  const marks = tags.filter((t) => !t.closing && (t.attrs.get("class") ?? "").split(/\s+/).includes("mark139"))
  if (marks.length === 0) return ["no mark"]
  if (marks.length !== 1) problems.push("not exactly one mark")
  for (const m of marks) {
    const classes = (m.attrs.get("class") ?? "").split(/\s+/)
    const ok = m.attrs.get("lang") === "hi" && m.attrs.get("translate") === "no" && m.attrs.get("aria-hidden") === "true" && classes.includes("notranslate")
    if (!ok) problems.push("attributes")
    // The content, up to the next tag, must be exactly the mark text, and that next tag must close this element.
    const next = tags.find((t) => t.start >= m.end)
    const between = html.slice(m.end, next ? next.start : html.length)
    const closeOk = next !== undefined && next.closing && next.name === m.name
    if (between !== MARK_139_TEXT || !closeOk) problems.push("text is not the Devanagari mark")
  }
  // Position: the first mark starts right after <body ...> and any whitespace (or at 0 when there is no body).
  const body = tags.find((t) => !t.closing && t.name === "body")
  let expectAt = 0
  if (body) {
    expectAt = body.end
    while (expectAt < html.length && /\s/.test(html[expectAt] as string)) expectAt++
  }
  const first = marks[0]
  if (first && first.start !== expectAt) problems.push("not first in body")
  return problems
}
