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

const FUNCTIONS = join(import.meta.dir, "..", "..", "..", "supabase", "functions")
const SHARED = join(FUNCTIONS, "_shared")

// The supabase helpers are loaded at run time, not with a static import: they use Deno-style ".ts" import paths,
// which this app's tsc rejects, and the app build must not pick them up. Bun runs them fine from this path.
type Outbound = { buildOutbound: (cls: string, subject: string, opts: object) => object; resendPayload: (to: string, out: object, body: { html: string; text: string }) => Record<string, unknown> }
type Mark = { MARK_139_TEXT: string; withMark139Html: (html: string) => string; withMark139Text: (text: string) => string }
const { buildOutbound, resendPayload } = (await import(join(SHARED, "mail-outbound.ts"))) as Outbound
const { MARK_139_TEXT, withMark139Html, withMark139Text } = (await import(join(SHARED, "mark139.ts"))) as Mark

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
  test("every page mark carries lang hi, translate no and the notranslate class", () => {
    const APP = join(import.meta.dir, "..", "..")
    const pages = walk(APP).filter(
      (f) => f.endsWith(".html") && !/[\\/](node_modules|dist)[\\/]/.test(f) && readFileSync(f, "utf8").includes('class="mark139'),
    )
    expect(pages.length).toBeGreaterThan(20)
    for (const f of pages) {
      const tag = readFileSync(f, "utf8").match(/<div class="mark139[^"]*"[^>]*>/)?.[0] ?? ""
      expect(tag.includes('lang="hi"') && tag.includes('translate="no"') && /class="mark139 notranslate"/.test(tag), f).toBe(true)
    }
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
  test("a mark with a child element is outside the recognised form (documented limit; the page check still catches it)", () => {
    const out = withMark139Html(`<html><body><p>Hi</p><div class="mark139"><span>${MARK_139_TEXT}</span></div></body></html>`)
    expect(out.split(MARK_139_TEXT).length - 1).toBe(2)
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
