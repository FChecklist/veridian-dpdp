// VERIDIAN DPDP -- the "139" mark for e-mails.
//   Project: VERIDIAN DPDP (dpdp-app / supabase functions)   Version: 0.2.7   Change ID: unverified
//   Date: 2026-12-11   Release: S-B2
//
// PURPOSE: the owner ruled (2 Dec 2026, binding) that the number 139 appears only in
// Devanagari (१३९), on every product, e-mail and web page. It is a static symbol: it is
// never translated and never switches language. This file is the one place that writes it
// into outbound e-mail, so no mail can go out without it.
//
// WHY THE TOP: the mark sits at the top of every mail, the same place it sits at the top of
// every web page. A reader sees it first, and a mail client that trims the bottom of a long
// message cannot cut it off.
//
// PURE MODULE: no Deno global and no network, so the bun tests in dpdp-app can run it.

/** The mark itself: Devanagari digits ONE, THREE, NINE (U+0967 U+0969 U+096F). Spells १३९. */
export const MARK_139_TEXT = "१३९"

// The same element the web pages use (class mark139, lang hi, aria-hidden), styled inline because
// mail clients ignore stylesheets. It is aria-hidden so a screen reader does not read a Devanagari number out loud.
// GATES rule 7 (owner): translate="no" and class "notranslate" stop a browser or mail client from
// translating the Devanagari digits. The class list keeps "mark139" and adds "notranslate".
const MARK_139_HTML =
  `<div class="mark139 notranslate" lang="hi" translate="no" aria-hidden="true" style="font:400 8px/1 'Nirmala UI','Noto Sans Devanagari',system-ui,sans-serif;` +
  `text-align:center;opacity:.55">${MARK_139_TEXT}</div>`

// Plain-English: strip every mark already in the HTML, wherever it sits, so one correct mark can go at the top.
// A mark is any element whose class list has the token mark139 (quoted, unquoted, any attribute order or spacing).
// The element is removed whole, up to its matching close tag (nested same-name tags are counted). Attribute values
// are read whole, so a ">" inside a quoted value does not end the tag. html, head and body are never removed.
const OPEN_TAG_RE = /<([a-zA-Z][\w-]*)((?:(?:\s+|(?<=["']))[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>/g
const ATTR_RE = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
const NEVER_REMOVE = new Set(["html", "head", "body"])

function hasMarkClass(attrText: string): boolean {
  for (const a of attrText.matchAll(ATTR_RE)) {
    if ((a[1] ?? "").toLowerCase() !== "class") continue
    const value = a[2] ?? a[3] ?? a[4] ?? ""
    if (value.split(/\s+/).includes("mark139")) return true
  }
  return false
}

type Range = [number, number]

// The spans of HTML comments. An unclosed comment runs to the end of the document.
function commentRanges(html: string): Range[] {
  const ranges: Range[] = []
  let i = html.indexOf("<!--")
  while (i >= 0) {
    const close = html.indexOf("-->", i + 4)
    const end = close < 0 ? html.length : close + 3
    ranges.push([i, end])
    i = html.indexOf("<!--", end)
  }
  return ranges
}

function inRanges(index: number, ranges: Range[]): boolean {
  return ranges.some(([s, e]) => index >= s && index < e)
}

// Index just after the matching close tag for an element named `name` whose open tag ends at `from`; -1 when none.
// Every tag is read with the quote-aware shape of OPEN_TAG_RE, so a "</div>" or ">" inside a quoted attribute of any
// other tag is not a tag. Only tags with the same name move the depth count.
function closeEnd(html: string, name: string, from: number, comments: Range[]): number {
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:(?:\s+|(?<=["']))[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>/g
  re.lastIndex = from
  let depth = 1
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (inRanges(m.index, comments)) continue
    if ((m[2] ?? "").toLowerCase() !== name) continue
    if (m[1] === "/") {
      depth--
      if (depth === 0) return m.index + m[0].length
    } else if (!/\/\s*>$/.test(m[0])) {
      depth++
    }
  }
  return -1
}


function stripMarks(html: string): string {
  const comments = commentRanges(html)
  let out = ""
  let pos = 0
  for (const m of html.matchAll(OPEN_TAG_RE)) {
    const start = m.index ?? 0
    if (start < pos) continue // inside an element already removed
    if (inRanges(start, comments)) continue // a mark inside an HTML comment is inert: it is not rendered, so it is left alone
    const name = (m[1] ?? "").toLowerCase()
    if (NEVER_REMOVE.has(name) || !hasMarkClass(m[2] ?? "")) continue
    // A self-closing mark tag (<div class="mark139"/>) has no content and no close tag: only the tag goes.
    if (/\/\s*>$/.test(m[0])) {
      out += html.slice(pos, start)
      pos = start + m[0].length
      continue
    }
    const end = closeEnd(html, name, start + m[0].length, comments)
    out += html.slice(pos, start)
    // With no close tag, the mark is its open tag and its text: both go, up to the next tag (the text after that is kept).
    if (end < 0) {
      const next = html.indexOf("<", start + m[0].length)
      pos = next < 0 ? html.length : next
    } else {
      pos = end
    }
  }
  return out + html.slice(pos)
}

/**
 * The HTML body with exactly one mark, as its first child, so it sits at the top of the mail.
 * Every mark already present is taken out first (wherever it sits, whatever its markup), then one correct mark is put in.
 * So a retry is unchanged and a misplaced mark is moved, never doubled. An empty body stays empty (nothing to mark).
 */
export function withMark139Html(html: string): string {
  if (!html) return html
  const stripped = stripMarks(html)
  // The <body> tag that counts is the first one outside an HTML comment (a commented-out body is not a body).
  const comments = commentRanges(stripped)
  const bodyRe = /<body(?:(?:\s+|(?<=["']))[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?>/gi
  let open: RegExpExecArray | null = null
  for (let m = bodyRe.exec(stripped); m; m = bodyRe.exec(stripped)) {
    if (!inRanges(m.index, comments)) {
      open = m
      break
    }
  }
  if (!open) return MARK_139_HTML + stripped // a fragment with no <body>: the mark goes first
  const at = open.index + open[0].length
  return stripped.slice(0, at) + MARK_139_HTML + stripped.slice(at)
}

/**
 * The plain-text body with the mark on its first line, then a blank line.
 * Adds it only once (same reason as above). An empty text stays empty.
 */
export function withMark139Text(text: string): string {
  if (!text) return text
  if (text.startsWith(`${MARK_139_TEXT}\n`)) return text
  return `${MARK_139_TEXT}\n\n${text}`
}
