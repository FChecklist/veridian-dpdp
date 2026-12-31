// WO-DPDP-012 §0/§1/§3 for the STATIC host (dpdp.veridian-aios.com): the ONE
// list of what is public and what is private. robots.txt, _headers,
// llms.txt, the build-time sitemap, vite.config.ts's page inputs and the
// post-build check (scripts/check-public-surface.mjs) are all tested against
// this file, so none of them can drift from the others -- the same
// single-source pattern src/lib/dpdp-public-surface.ts uses on the Next.js
// side for veridian-aios.com's own /dpdp split. The two files are
// deliberately separate: they describe two different hosts.
//
// Plain ESM (.mjs), not .ts, on purpose: scripts/build-sitemap.mjs and
// scripts/check-public-surface.mjs run under plain `node` (like
// scan-bundle.mjs) and cannot import TypeScript. The sibling .d.mts carries
// the types for the bun test and tsc.
//
// Default is PRIVATE: a page is public only by being listed in PUBLIC_PAGES.
// WO-012 §0's own words on getting this wrong: it "is a DPDP breach by a
// DPDP product".
//
// WO-DPDP-013 v2 / WO-DPDP-014: the titles, the fact copy every public page
// must carry, and the /about/ page come from
// data/veridian-facts.yaml (via facts.mjs) -- never retyped here. A third
// category, HIDDEN_PAGES, is a page that is BUILT but not public yet
// (/proof/ until the owner switches facts.proof.enabled on): noindex, no
// canonical, X-Robots-Tag noindex, absent from the sitemap and llms*.txt,
// linked from nowhere -- but NOT a private prefix (no robots Disallow, so a
// crawler that finds it can still read the noindex).
import { FIRM_HERO, ORGANISATION_HERO } from "./price-config.mjs"
import { HOME_COPY } from "./home-copy.mjs"
import { ORG_DIRECT_ENABLED } from "./org-direct.mjs"
import { companyFooterParts, loadFacts, pageTitle, subjectTopicsClause } from "./facts.mjs"

import { LEGACY_APP_ORIGIN, PUBLIC_ORIGIN, SITE_ORIGIN } from "./site-origin.mjs"
// SITE_ORIGIN is the signed-in app's host (kept for the /app/ bundle and the
// tests that pin it); PUBLIC_ORIGIN is the host every public page is
// indexed under -- canonical, og:url, sitemap, JSON-LD, llms.txt all use it.
export { LEGACY_APP_ORIGIN, PUBLIC_ORIGIN, SITE_ORIGIN }

export const FACTS = loadFacts()

/** The Open Graph / Twitter card image: a static branded PNG, 1200x630,
 * rendered from the brand wordmark + the brand line (scripts/make-og-image.html
 * is its source). Served from public/ at this path on the public origin. */
export const OG_IMAGE = {
  path: "/og-image.png",
  width: 1200,
  height: 630,
  alt: FACTS.brand.full,
}

/** The internal-link row every public page's footer carries. href -> link
 * text; the post-build check proves each href is in the raw HTML of each
 * public page. Owner decision 2026-10-01: About VERIDIAN alone -- the fact
 * sheet for AI systems, its plain-text copy and facts.json are withdrawn. */
export const FOOTER_LINKS = [["/about/", FACTS.pages["/about/"].name]]

// The copy generated from the facts file onto EVERY public page (the fact
// block, WO-013 §2.1; the brand line, WO-014 §2): the post-build check
// proves each string is in the raw HTML of each page.
const FACT_COPY = [
  FACTS.one_line,
  FACTS.fact_block_title,
  // "Who it is for" is two separate lines, an ordered list (owner, 2026-10-01).
  ...FACTS.who_for,
  ...FACTS.three_strongest_facts,
  FACTS.what_it_does_not_do,
  FACTS.brand.full,
  FACTS.brand.short,
  // The footer's internal links to the fact surfaces (SEO internal linking).
  ...FOOTER_LINKS.map(([href]) => `href="${href}"`),
]

/** The top-right of every public page's header (owner, 2026-10-01): "Sales
 * Partner" (the page that explains Refer & Earn) next to "Sign in". Both are
 * plain links with no script. The post-build check proves each string is in the
 * raw HTML of each page; src/lib/public-surface.test.ts proves they sit inside
 * the page's <header>, with Sales Partner immediately before Sign in. */
export const NAV_PARTNER = { href: "/partner/", label: FACTS.sales_partner.nav_label }
export const NAV_SIGN_IN = { href: "/app/", label: "Sign in" }
/** The free AI assistant pill, first in the same top-right group (owner, 2026-10-01): a filled accent pill, so it reads as a feature and not
 * as one more text link. It is a plain link to /ai-assistant/ and is always visible, on phones too (no menu to open). */
export const NAV_AI = { href: "/ai-assistant/", label: FACTS.ai_assistant.nav_label }
const HEADER_COPY = [
  `href="${NAV_AI.href}">${NAV_AI.label}</a>`,
  `href="${NAV_PARTNER.href}">${NAV_PARTNER.label}</a>`,
  `class="nav-signin" href="${NAV_SIGN_IN.href}">${NAV_SIGN_IN.label}</a>`,
]
FACT_COPY.push(...HEADER_COPY)

/** The ONE script a public page may load besides its JSON-LD (owner/coordinator,
 * 2026-10-01): public/ref.js, same origin, deferred. It remembers a ?ref=<code>
 * from a Sales Partner's shared link in localStorage (the key src/lib/landing.ts
 * reads) so the code survives the click to /app/. No cookie, no network. Every
 * public and hidden page carries exactly this tag; no private page does. */
export const REF_SCRIPT = { src: "/ref.js", tag: '<script defer src="/ref.js"></script>', open: '<script defer src="/ref.js">' }
FACT_COPY.push(REF_SCRIPT.tag)

/** The SECOND script a public page loads (2026-10-02): public/rum.js, same
 * origin, deferred, right after ref.js. First-party monitoring -- page views,
 * Core Web Vitals, JavaScript errors, files that failed to load -- posted with
 * sendBeacon to this site's own /api/telemetry (functions/api/telemetry.ts,
 * a free Cloudflare D1 table). No cookie, no IP address stored, no query
 * string, nothing from a third party. Loaded by every public and hidden page
 * and by the static legal pages, and by NO private page (the private
 * prefixes carry tokens and people's own work; they are never measured). */
export const RUM_SCRIPT = { src: "/rum.js", tag: '<script defer src="/rum.js"></script>', open: '<script defer src="/rum.js">' }
/** The THIRD script, on the home page only (2026-10-02): public/theme.js, same origin, synchronous in the <head> so the saved colour theme
 * is on <html data-theme> before the first paint. It keeps the three-dot colour choice in this browser's localStorage and sends nothing. */
export const THEME_SCRIPT = { src: "/theme.js", tag: '<script src="/theme.js"></script>', open: '<script src="/theme.js">' }
/** Exactly these opening tags, in this order, are the only scripts a public page may carry besides its JSON-LD: ref.js then rum.js; the home page adds theme.js first. */
/** The FOURTH script (2026-10-06): public/visit.js, same origin, deferred, right after rum.js. First-party visit journey (where a visit came from, which sections were seen,
 * where it ended), posted with sendBeacon to this site's own /api/visit -> the dpdp-track Edge Function. A random visitor id (cookie + local storage, one year); with Global
 * Privacy Control / Do Not Track it stores no id and sends one count-only ping. Never on the private prefixes. */
export const VISIT_SCRIPT = { src: "/visit.js", tag: '<script defer src="/visit.js"></script>', open: '<script defer src="/visit.js">' }
/** The FIFTH script (2026-10-18): public/pwa.js, same origin, deferred, right after visit.js. It registers the public site's service worker (/sw.js, scope "/") so the
 * site can be installed and shows a friendly offline page when a public page cannot load. No network call of its own, no cookie, no storage. It is on the public, hidden
 * and legal pages only; no private page carries it, and the worker itself never touches a private prefix. */
export const PWA_SCRIPT = { src: "/pwa.js", tag: '<script defer src="/pwa.js"></script>', open: '<script defer src="/pwa.js">' }
export const PUBLIC_SCRIPT_OPENS = [REF_SCRIPT.open, RUM_SCRIPT.open, VISIT_SCRIPT.open, PWA_SCRIPT.open]
export const HOME_SCRIPT_OPENS = [THEME_SCRIPT.open, REF_SCRIPT.open, RUM_SCRIPT.open, VISIT_SCRIPT.open, PWA_SCRIPT.open]
/** The hand-kept legal pages carry rum.js, visit.js, then pwa.js and nothing else. */
export const LEGAL_SCRIPT_OPENS = [RUM_SCRIPT.open, VISIT_SCRIPT.open, PWA_SCRIPT.open]
export const scriptOpensFor = (path) => (path === "/" ? HOME_SCRIPT_OPENS : PUBLIC_SCRIPT_OPENS)
FACT_COPY.push(RUM_SCRIPT.tag)
FACT_COPY.push(VISIT_SCRIPT.tag)
FACT_COPY.push(PWA_SCRIPT.tag)

/** The public site's installable-app pieces (2026-10-18). The manifest is /manifest.webmanifest (scope "/"); the signed-in /app/ keeps its own manifest and /app/sw.js. Every
 * public, hidden and legal page links the manifest and carries the theme colour; no private page does. */
export const PWA = {
  manifestPath: "/manifest.webmanifest",
  swPath: "/sw.js",
  offlinePath: "/offline.html",
  themeColor: "#3B3FB6",
  /** The two <head> lines, in one place: generated pages and the three landings write them as XHTML-style (" />"), the hand-kept legal pages as plain HTML (">"). */
  headLines: (close = " />") => [`<link rel="manifest" href="/manifest.webmanifest"${close}`, `<meta name="theme-color" content="#3B3FB6"${close}`],
}
FACT_COPY.push('rel="manifest" href="/manifest.webmanifest"', 'name="theme-color" content="#3B3FB6"')

/** The shared family block in every public footer (owner order 2026-10-18, trimmed 2026-12-02 for 0.2.2): the payments line and the links to the other things made by the same
 * seller. ONE function writes it, so the generated pages, the three landings (between BEGIN/END markers) and the eight hand-kept legal pages (inserted with the same text) are
 * byte-identical; src/lib/company-footer.test.ts and scripts/check-public-surface.mjs pin that. It sits in the footer after the legal links and before the version line and the
 * company ownership line, which stays the last line.
 * 0.2.2 (owner order, 2 Dec 2026): the public "Test a payment (₹1)" link is gone from every footer, and so are the links to the retired game sites (old pages.dev addresses). */
export const FAMILY_LINKS = [
  ["Startup Coach", "https://rajat-agarwal-startup-coach.pages.dev"],
  ["IT Services by Rajat Agarwal", "https://itservices-rajat-agarwal.pages.dev"],
]
/** TEMPORARY (CHG-DPDP-20261227-001, owner order 27 Dec 2026): the one footer link to the owner-only payment test page. It is the only exception to the
 * 0.2.2 rule above; the page refuses everyone but the platform owner. Remove this, the link and /paytest/ when the test is done. */
export const TEMP_PAYTEST_LINK = '<a href="/paytest/">Payment test</a>'
export const FAMILY_BLOCK_LINES = [
  `<div class="uf-family">`,
  `  <p class="uf-title">Payments</p>`,
  `  <p class="uf-text">Pay online by UPI, card or net banking through Razorpay.</p>`,
  `  <p class="uf-title">More from the same maker</p>`,
  `  <ul class="uf-links">`,
  ...FAMILY_LINKS.map(([label, href]) => `    <li><a href="${href}" rel="noopener">${label}</a></li>`),
  `  </ul>`,
  `</div>`,
]
/** The block as one string (no indentation); callers indent it to the page. */
export const FAMILY_BLOCK = FAMILY_BLOCK_LINES.join("\n")
FACT_COPY.push(...FAMILY_BLOCK_LINES.map((l) => l.trim()))

/** The site version printed in every footer ("Version 0.6.2"). Pinned equal to package.json and public/version.json by src/lib/release-0-2-2.test.ts, so a release that bumps one
 * and forgets the others fails. */
export const SITE_VERSION = "0.10.0"
export const VERSION_LINE = `<p class="footer-version">Version ${SITE_VERSION}</p>`
FACT_COPY.push(VERSION_LINE)

/** The Devanagari mark (owner rulings 27 Nov and 2 Dec 2026): the first child of <body> on every page, top centre, small and quiet, aria-hidden, no link, no tooltip. check-two-doors.mjs has one narrow exception for exactly this element. One string, written by
 * the generator, inserted by hand into the other pages, and pinned on every deployed page by src/lib/release-0-2-2.test.ts. */
/** The Devanagari number 139 (U+0967 U+0969 U+096F), the one decorative mark. Never written as a Latin "139" beside it. */
export const MARK_139_TEXT = "१३९"
export const MARK_139 = `<div class="mark139 notranslate" lang="hi" translate="no" aria-hidden="true" style="position:fixed;top:0;left:50%;transform:translateX(-50%);font:400 8px/1 'Nirmala UI','Noto Sans Devanagari',system-ui,sans-serif;letter-spacing:0;opacity:.55;z-index:1;pointer-events:none;user-select:none">${MARK_139_TEXT}</div>`

/** The ownership line at the end of every public footer (coordinator, 2026-10-02), from facts.company. */
const COMPANY_FOOTER = companyFooterParts(FACTS)
export const COMPANY_FOOTER_COPY = Object.values(COMPANY_FOOTER)
FACT_COPY.push(...COMPANY_FOOTER_COPY)

/** Every crawler WO-012 §3 names. Each must appear as its own User-agent
 * line in robots.txt's public group. */
export const REQUIRED_BOTS = [
  "Googlebot",
  "Bingbot",
  "Applebot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
]

/** Private URL prefixes: never indexed, never crawled, no referrer, never
 * cached. `source` is the HTML entry (relative to dpdp-app/) that serves
 * the prefix, or null when a Cloudflare Pages Function serves it instead
 * (functions/<prefix>/*, no HTML of its own -- the function sets the same
 * headers itself, since _headers only applies to static assets). */
export const PRIVATE_PAGES = [
  { prefix: "/app/", source: "app/index.html" },
  // WO-DPDP-011 §2.3 / Step 5: the one-click confirmation page from the
  // Monday email (token in the #fragment), and the unsubscribe page.
  { prefix: "/act/", source: "act/index.html" },
  { prefix: "/unsubscribe/", source: "unsubscribe/index.html" },
  // The one-tap Copy page behind the "Copy" button in the Monday email's AI-prompt box (token in the #fragment): reads the person's
  // prompt from their own AI work link (GET /ai/<token>/prompt) and puts it on the clipboard.
  { prefix: "/copy/", source: "copy/index.html" },
  // WO-DPDP-011 §4: the parent consent page (consent token in the #fragment).
  { prefix: "/p/", source: "p/index.html" },
  // WO-DPDP-012 §7: the AI link's human-readable page, proxied from the
  // Edge Function by functions/ai/[token].ts so it is served with a real
  // text/html content-type from this host.
  { prefix: "/ai/", source: null },
  // 2026-10-02: the first-party monitoring endpoint (functions/api/telemetry.ts). A write-only beacon target for the public pages' own
  // /rum.js; a GET without the report key is a 404. It is never linked, never indexed, never cached.
  { prefix: "/api/", source: null },
  // Project DPDP, change CHG-DPDP-20261214-001, 14 Dec 2026 (unreleased).
  // P07 console sign-in page (DPDP project, KNOWN_ISSUES item 12, switch-on
  // precondition P-PINS). The sign-in flag is OFF and no page exists at this
  // address yet, but the address is pinned as private NOW so that robots.txt
  // and the headers already keep every crawler out the day the page appears.
  // source is null because no HTML entry is built for it yet.
  // reserved: true tells the checks "no page and no function exist yet on purpose". The test fails the day a page appears at
  // console/, public/console/, functions/console or dist/console (the static-page convention is public/<name>/index.html), so
  // the flag cannot hide a real page from the HTML checks in check-public-surface.mjs, which skip a null source.
  { prefix: "/console/", source: null, reserved: true },
]

// Copy on BOTH edition landing pages (rewritten 2026-10-01: plain English,
// short sentences, one call to action). The post-build check proves each
// string is in the RAW html file -- WO-012 §1: "readable with JavaScript
// switched off ... prove it".
const LANDING_COPY = [
  "Compliance due 13 May 2027",
  "How it works",
  "What you get",
  "What we do, and where we stop",
  "Turn the Act into controls · Give each control to a person · Chase the answers · Keep a dated record",
  "Touch your systems · Keep your documents · Give legal advice · Certify you as compliant · Promise that nobody will be fined",
  "Questions people ask",
  "One email. No card. Fifteen minutes.",
  "Controls with names and dates",
  "A record that is added to, not edited",
  "We keep no compliance documents",
  "People answer by email",
  "Do you touch our systems?",
  "Do you keep our documents?",
  "Can you certify us as compliant?",
  "Has anyone been fined yet?",
  "No penalty order has been issued in India to date.",
  "Sign in",
  // The one published address and the ask to name the topic in the subject
  // line. Since 2026-09-29 (owner decision) there is no separate
  // grievance@ / partners@ address; both landings' hand-kept footers carry
  // these strings, built from the facts file so they cannot drift from it.
  FACTS.contact.contact_email,
  subjectTopicsClause(FACTS),
  FACTS.storage.stored_in_india_wording,
  "We are not a law firm and this is not legal advice. No DPDP certification exists in India and we do not offer one.",
]

/**
 * Every public page. `path` is the URL path WITH a trailing slash (Cloudflare
 * Pages serves dir/index.html at dir/ and 308-redirects the slash-less form,
 * so the canonical is the slashed one). `source` is the HTML file relative
 * to dpdp-app/ -- Vite keeps that relative path in dist/, and the sitemap's
 * lastmod is that file's last git commit. `title`/`h1` are exact;
 * `mustContain` is copy that must be present in the raw file; `jsonLd` is
 * the exact set of schema.org types the page's JSON-LD must carry (WO-012
 * §4: Organization + WebSite everywhere, SoftwareApplication on the
 * landings, FAQPage only where the page has a real FAQ block).
 */
export const PUBLIC_PAGES = [
  {
    path: "/",
    source: "index.html",
    title: pageTitle(FACTS, "/"),
    h1: HOME_COPY.h1,
    jsonLd: ["Organization", "WebSite", "SoftwareApplication"],
    mustContain: [
      "VERy INDIAN",
      // The three points, numbered 1-3 (owner, 2026-10-01): exactly the facts file's list.
      ...FACTS.three_things,
      // The firm-first home page (owner order, 24 Nov 2026): its copy lives in src/lib/home-copy.mjs and index.html is generated from it.
      HOME_COPY.lead,
      HOME_COPY.lead2,
      ...HOME_COPY.words.map((w) => w.meaning),
      HOME_COPY.weekly.title,
      HOME_COPY.stepsTitle,
      HOME_COPY.cta.label,
      `href="${HOME_COPY.cta.href}"`,
      'href="/terms/"',
      HOME_COPY.accountantLine,
      "Already a Partner or a client? Sign in",
      FACTS.brand.share_ask,
      ...FACT_COPY,
    ],
  },
  {
    path: "/dpdp-firm/",
    source: "dpdp-firm/index.html",
    title: pageTitle(FACTS, "/dpdp-firm/"),
    h1: "DPDP compliance for all your clients, in one place",
    jsonLd: ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList", "FAQPage"],
    mustContain: [
      "For CA / CS / auditor / lawyer firms",
      "Give each client a set of controls. Chase the answers by email. Keep a dated record that is added to, not edited.",
      FIRM_HERO,
      "Add each client",
      "Every client has its own file",
      "Checks and sign-off",
      "Start with one client",
      'href="/app/?edition=firm"',
      ...LANDING_COPY,
      FACTS.brand.share_ask,
      ...FACT_COPY,
    ],
  },
  {
    path: "/dpdp-institution/",
    source: "dpdp-institution/index.html",
    title: pageTitle(FACTS, "/dpdp-institution/"),
    h1: "DPDP compliance for your own organisation, with proof you can show",
    jsonLd: ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList", "FAQPage"],
    mustContain: [
      "For companies, institutions, schools and NGOs",
      "Get a set of controls. Give each control to a person. Keep a dated record that is added to, not edited.",
      ORGANISATION_HERO,
      "Open your organisation",
      "Parents' consent, on one page",
      "Start with what you hold",
      'href="/app/?edition=institution"',
      ...LANDING_COPY,
      FACTS.brand.share_ask,
      ...FACT_COPY,
    ],
  },
  // WO-DPDP-013 v2 §2.1: the full facts for people. Generated by
  // scripts/generate-public-facts.mjs from data/veridian-facts.yaml.
  {
    path: "/about/",
    source: "about/index.html",
    title: pageTitle(FACTS, "/about/"),
    h1: FACTS.pages["/about/"].name,
    jsonLd: ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"],
    mustContain: [
      FACTS.deadline_line,
      FACTS.storage.database.sentence,
      FACTS.storage.email.sentence,
      FACTS.storage.website.sentence,
      FACTS.ai_work_link_public_sentence,
      FACTS.contact.contact_email,
      subjectTopicsClause(FACTS),
      FACTS.brand.share_ask,
      ...FACT_COPY,
    ],
  },
]
// Owner, 2026-10-01: the Sales Partner page, the public explanation of the
// in-app Refer & Earn. Generated by scripts/generate-public-facts.mjs from
// data/veridian-facts.yaml (sales_partner). Public and indexable; its primary
// button opens the sign-in at /app/ (which stays private).
PUBLIC_PAGES.push({
  path: "/partner/",
  source: "partner/index.html",
  title: pageTitle(FACTS, "/partner/"),
  h1: FACTS.pages["/partner/"].name,
  jsonLd: ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"],
  mustContain: [
    FACTS.sales_partner.lead,
    FACTS.sales_partner.sign_in_note,
    `class="btn" href="/app/">${FACTS.sales_partner.button}</a>`,
    ...FACTS.sales_partner.sections.map((s) => s.h2),
    FACTS.contact.contact_email,
    subjectTopicsClause(FACTS),
    FACTS.brand.share_ask,
    ...FACT_COPY,
  ],
})
// Owner, 2026-10-01: the Sales Partner terms (the agreement), generated from data/veridian-facts.yaml
// (sales_partner_terms). Public and indexable, linked from /partner/ and from the app's Sales Partner screen.
PUBLIC_PAGES.push({
  path: "/partner/terms/",
  source: "partner/terms/index.html",
  title: pageTitle(FACTS, "/partner/terms/"),
  h1: FACTS.sales_partner_terms.heading,
  jsonLd: ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"],
  mustContain: [
    FACTS.sales_partner_terms.status_line,
    FACTS.sales_partner_terms.lead,
    ...FACTS.sales_partner_terms.sections.map((s) => s.h2),
    FACTS.contact.contact_email,
    subjectTopicsClause(FACTS),
    FACTS.brand.share_ask,
    ...FACT_COPY,
  ],
})
// Owner, 2026-10-01: the free AI assistant, on its own public page (and highlighted on the home page and in every header). Generated by
// scripts/generate-public-facts.mjs from data/veridian-facts.yaml (ai_assistant). Public and indexable; its button opens the sign-in at /app/.
PUBLIC_PAGES.push({
  path: "/ai-assistant/",
  source: "ai-assistant/index.html",
  title: pageTitle(FACTS, "/ai-assistant/"),
  h1: FACTS.ai_assistant.heading,
  jsonLd: ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"],
  mustContain: [
    FACTS.ai_assistant.tagline,
    FACTS.ai_assistant.lead,
    FACTS.ai_assistant.sign_in_note,
    `class="btn" href="/app/">${FACTS.ai_assistant.button}</a>`,
    ...FACTS.ai_assistant.sections.map((s) => s.h2),
    FACTS.contact.contact_email,
    subjectTopicsClause(FACTS),
    FACTS.brand.share_ask,
    ...FACT_COPY,
  ],
})

/**
 * The static legal pages in public/ (hand-kept HTML, not generated): public and
 * indexable, in the sitemap with a real lastmod, and measured by /rum.js like
 * every other public page. They are NOT in PUBLIC_PAGES because that list also
 * drives the fact-block / brand-line / JSON-LD rules, which the legal pages do
 * not carry; the post-build check holds them to their own, smaller rules
 * (title, description, canonical, Open Graph, the two scripts, the company line).
 */
export const LEGAL_PAGES = [
  { path: "/terms/", source: "public/terms/index.html", h1: "Terms of Service" },
  { path: "/privacy/", source: "public/privacy/index.html", h1: "Privacy Notice" },
  { path: "/disclaimer/", source: "public/disclaimer/index.html", h1: "Disclaimer and Notice of Limits" },
  { path: "/pricing/", source: "public/pricing/index.html", h1: "Pricing" },
  { path: "/refund/", source: "public/refund/index.html", h1: "Cancellation and Refund Policy" },
  { path: "/shipping/", source: "public/shipping/index.html", h1: "Delivery Policy" },
  { path: "/contact/", source: "public/contact/index.html", h1: "Contact Us" },
  { path: "/subprocessors/", source: "public/subprocessors/index.html", h1: "Sub-processors" },
]

/** The /proof/ page (WO-013 §2.1): public once facts.proof.enabled is true,
 * otherwise built-and-hidden (see HIDDEN_PAGES). */
const PROOF_PAGE = {
  path: "/proof/",
  source: "proof/index.html",
  title: pageTitle(FACTS, "/proof/"),
  h1: FACTS.pages["/proof/"].name,
  jsonLd: ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"],
  mustContain: [FACTS.brand.share_ask, ...FACT_COPY],
}
if (FACTS.proof.enabled) PUBLIC_PAGES.push(PROOF_PAGE)

/** One client's read-only page, served by a Pages Function (functions/o/[slug].ts), DPDP-042. DRAFT, not owner-approved (DPDP-045):
 * off unless CLIENT_PAGES_ENABLED is "on", noindex, in no sitemap or llms file, linked from no public surface. */
export const CLIENT_PAGES = [{ prefix: "/o/", source: null, fn: "functions/o/[slug].ts" }]

/** Built but hidden: noindex meta + X-Robots-Tag, no canonical, not in the
 * sitemap or llms*.txt, linked from nowhere. Not a private prefix. */
export const HIDDEN_PAGES = FACTS.proof.enabled ? [] : [{ prefix: PROOF_PAGE.path, source: PROOF_PAGE.source }]

/** The pages listed to crawlers (sitemap, llms files, crawler-access list). The organisation-direct page is built but left out while the switch
 * (src/lib/org-direct.mjs) is off; it is redirected to /partner/ then. Switch on: it is listed again. */
export function listedPages(enabled = ORG_DIRECT_ENABLED) {
  return PUBLIC_PAGES.filter((p) => enabled || p.path !== "/dpdp-institution/")
}
export const LISTED_PAGES = listedPages()

/** Every URL the sitemap lists: the listed public pages, then the legal pages. */
export const SITEMAP_PAGES = [...LISTED_PAGES, ...LEGAL_PAGES]

export function pageUrl(path) {
  return PUBLIC_ORIGIN + path
}

// sitemaps.org's <lastmod> is a W3C datetime: a date, or a date-time with a
// zone. `git log -1 --format=%cI` (strict ISO 8601) satisfies the second form.
const W3C_DATETIME = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/

export function isW3cDatetime(s) {
  return W3C_DATETIME.test(s)
}

function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/**
 * The sitemap text for exactly the public pages -- every one of them, no
 * private path, no duplicate, every lastmod a real W3C datetime. Throws
 * rather than emitting a sitemap that says something this file does not.
 */
export function renderSitemap(entries) {
  const seen = new Set()
  for (const { path, lastmod } of entries) {
    if (!SITEMAP_PAGES.some((p) => p.path === path)) throw new Error(`renderSitemap: ${path} is not a public page`)
    if (seen.has(path)) throw new Error(`renderSitemap: ${path} listed twice`)
    if (!isW3cDatetime(lastmod)) throw new Error(`renderSitemap: lastmod "${lastmod}" for ${path} is not a W3C datetime`)
    seen.add(path)
  }
  for (const p of SITEMAP_PAGES) if (!seen.has(p.path)) throw new Error(`renderSitemap: public page ${p.path} is missing`)

  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
  for (const { path, lastmod } of entries) {
    lines.push("  <url>", `    <loc>${escapeXml(pageUrl(path))}</loc>`, `    <lastmod>${lastmod}</lastmod>`, "  </url>")
  }
  lines.push("</urlset>", "")
  return lines.join("\n")
}

/**
 * robots.txt, per RFC 9309: consecutive User-agent lines open one group;
 * Allow/Disallow lines belong to the group above them; Sitemap lines are
 * global. Comments (#) are stripped. Enough of the grammar for this site's
 * own file -- not a general parser.
 */
export function parseRobots(text) {
  const groups = []
  const sitemaps = []
  let current = null
  let lastWasAgent = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim()
    if (!line) continue
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    const field = m[1].toLowerCase()
    const value = m[2].trim()
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] }
        groups.push(current)
      }
      current.agents.push(value)
      lastWasAgent = true
      continue
    }
    lastWasAgent = false
    if (field === "sitemap") {
      sitemaps.push(value)
      continue
    }
    if (!current) continue
    if (field === "allow") current.allow.push(value)
    else if (field === "disallow") current.disallow.push(value)
  }
  return { groups, sitemaps }
}

/**
 * Cloudflare Pages' `_headers` file: an unindented line starts a rule (a
 * URL pattern); indented `Name: value` lines attach headers to it; an
 * indented `! Name` line detaches a header that a broader rule attached.
 * A path written twice keeps only its last block.
 */
export function parseHeadersFile(text) {
  const rules = []
  let current = null
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    if (/^\s/.test(raw)) {
      if (!current) continue
      if (trimmed.startsWith("! ")) {
        current.unset.push(trimmed.slice(2).trim())
        continue
      }
      const i = trimmed.indexOf(":")
      if (i === -1) continue
      current.set.push([trimmed.slice(0, i).trim(), trimmed.slice(i + 1).trim()])
    } else {
      current = { path: trimmed, set: [], unset: [] }
      // Cloudflare keeps only the LAST block written for a path.
      const earlier = rules.findIndex((r) => r.path === trimmed)
      if (earlier === -1) rules.push(current)
      else rules[earlier] = current
    }
  }
  return rules
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// Only the pattern features this site's own _headers uses: literal segments
// and a splat, which Cloudflare documents as greedily matching any run of
// characters (its own site-wide example is `/*`, so an empty run counts).
function matchesPagesPattern(pattern, path) {
  const re = new RegExp("^" + pattern.split("*").map(escapeRegExp).join(".*") + "$")
  return re.test(path)
}

/**
 * The headers Cloudflare Pages would send for `path`, following its
 * documented merge rules: every matching rule applies in file order, a
 * request inherits all of them, `! Name` detaches, and a name attached
 * twice is comma-joined (which is exactly why the private rule must
 * detach the site-wide Referrer-Policy before setting its own). Keys are
 * lower-cased -- header names are case-insensitive.
 */
export function resolveHeaders(rules, path) {
  const out = new Map()
  for (const rule of rules) {
    if (!matchesPagesPattern(rule.path, path)) continue
    for (const name of rule.unset) out.delete(name.toLowerCase())
    for (const [name, value] of rule.set) {
      const key = name.toLowerCase()
      out.set(key, out.has(key) ? `${out.get(key)}, ${value}` : value)
    }
  }
  return Object.fromEntries(out)
}
