/// <reference types="bun-types" />
// VERIDIAN DPDP -- the 139 mark on outbound e-mail.
//   Project: VERIDIAN DPDP   Version: 0.2.5   Change ID: unverified   Date: 2026-12-11   Release: S-B2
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
    const markAt = once.indexOf('class="mark139"')
    expect(markAt).toBeGreaterThan(once.indexOf("<body>"))
    expect(markAt).toBeLessThan(once.indexOf("<p>"))
    expect(once).toContain(`>${MARK_139_TEXT}</div>`)
    expect(withMark139Html(once)).toBe(once) // a retry must not stack a second mark
  })

  test("HTML with no <body> tag: the mark goes first", () => {
    const out = withMark139Html("<p>Hi</p>")
    expect(out.indexOf('class="mark139"')).toBeLessThan(out.indexOf("<p>"))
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
    expect(html).toMatch(/<body[^>]*>\s*<div class="mark139"[^>]*>१३९<\/div>\s*<p>Receipt<\/p>/)
  })

  test("a mail body with no <body> tag still starts with the mark", () => {
    const out = buildOutbound("monday", "Fragment", {})
    const p = resendPayload("person@example.com", out, { html: "<p>Fragment</p>", text: "Fragment" })
    expect(String(p.html).startsWith('<div class="mark139"')).toBe(true)
  })

  test("no template hand-places the mark (it is only ever added by the helper, at the top)", () => {
    // A template that writes class="mark139" itself could put it at the bottom. Only the helper module may write it.
    const offenders = walk(FUNCTIONS)
      .filter((f) => f.endsWith(".ts") && !/\.test\.ts$/.test(f) && !f.endsWith(join("_shared", "mark139.ts")))
      .filter((f) => readFileSync(f, "utf8").includes('class="mark139"'))
      .map((f) => f.slice(FUNCTIONS.length + 1).replace(/\\/g, "/"))
    expect(offenders).toEqual([])
  })

  test("every function that calls the Resend send API marks its mail (via resendPayload or the inbound withMark139Text)", () => {
    const senders = walk(FUNCTIONS)
      .filter((f) => f.endsWith(".ts") && !/\.test\.ts$/.test(f))
      .filter((f) => /https:\/\/api\.resend\.com\/emails["'`]/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(FUNCTIONS.length + 1).replace(/\\/g, "/"))
    // Seven send points exist in this tree: billing-mail (receipts, reminders), ai-link, audit-lifecycle, invoice, monday, partner, inbound.
    expect(senders.length).toBeGreaterThanOrEqual(7)
    for (const rel of senders) {
      const src = readFileSync(join(FUNCTIONS, rel), "utf8")
      expect(/resendPayload\(|withMark139Text\(/.test(src), rel).toBe(true)
    }
  })
})
