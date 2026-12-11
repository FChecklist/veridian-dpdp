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

// Plain-English: this recognises the mark by its class name ("mark139"), whatever other classes sit
// beside it. It is used so a body that already has the mark is not given a second one.
// Plain-English: finds any mark element already in the HTML, wherever it sits, so it can be removed.
// Only the mark's own div is matched (its content is digits only, so a simple pattern is enough).
const MARK_139_ELEMENT_RE = /<div\b[^>]*\bclass="[^"]*\bmark139\b[^"]*"[^>]*>[^<]*<\/div>/gi

/**
 * The HTML body with the mark as its first child, so it sits at the top of the mail.
 * Any mark already in the body is taken out first, then exactly one copy is put at the top.
 * So a body with the mark in the wrong place is moved to the top (not left misplaced), and a retry
 * never stacks a second mark. An empty body stays empty (nothing to mark).
 */
export function withMark139Html(html: string): string {
  if (!html) return html
  // Plain-English: remove every existing mark first, so the one we add is the only one.
  const cleaned = html.replace(MARK_139_ELEMENT_RE, "")
  const open = /<body\b[^>]*>/i.exec(cleaned) // the <body> tag, if the template has one
  if (!open) return MARK_139_HTML + cleaned // a fragment with no <body>: the mark goes first
  const at = open.index + open[0].length
  return cleaned.slice(0, at) + MARK_139_HTML + cleaned.slice(at)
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
