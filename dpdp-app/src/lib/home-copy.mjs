// ALL the home page copy (owner order, 24 Nov 2026: firm-first redesign), in one place so it can be translated later.
// scripts/generate-home.mjs writes renderHome(HOME_COPY) into index.html between the "generated: home-firm-first" markers; `--check` (run by `bun run build`)
// fails if the committed page differs, and src/lib/home-copy.test.ts pins the standard sentences, the plain-English rules and the absence of tick boxes.
//
// Rules for anything added here: short sentences, simple English, no "my" or "your" (the owner's hero title is the one exception), no tick box, no number, date or section of the Act unless it is
// checked against the official text (spec/veridian-dpdp.html is the repo's own copy) and the source is cited. "Penalties are high" is the whole penalty claim.
import { ORG_DIRECT_ENABLED } from "./org-direct.mjs"
// Words the claims register bans (data/claims-register.yaml) stay out. Plain ESM so node scripts can read it; the .d.mts carries the types.

// Project DPDP. The hero title, chosen by the owner. It is the one place to change it: edit the next line, then run `node scripts/generate-home.mjs`.
export const HERO_TITLE = "Add DPDP to your practice"
// The tagline shown above the hero title.
export const TAGLINE = "Discover, Decide, Do"

export const HOME_COPY = {
  eyebrow: TAGLINE,
  h1: HERO_TITLE,
  lead: "DPDP is more than an IT job. It is regular data hygiene, kept up by a process that stands apart from the IT team. Clients can ask their CA / CS / auditor / lawyer firm about it.",
  lead2: "VERIDIAN gives the firm a simple routine for each client: Discover, Decide, Do, with a dated record at every step.",
  cta: { label: "Become a partner firm", href: "/dpdp-firm/" },
  salesLink: { label: "Become a Sales Partner", href: "/partner/" },
  cta2: { label: "See how it works", href: "#how" },
  ctaNote: "For a CA / CS / auditor / lawyer firm and for an Accountant Partner.",
  signIn: { label: "Already a Partner or a client? Sign in", href: "/app/" },
  under: ["Sign in with an e-mail. No password.", "Simple. Step by step.", "A free AI assistant helps with each step"],
  strip: [
    "Built for DPDP Act 2023 & Rules 2025",
    "Simple steps: Discover, Decide, Do",
    "A free AI assistant helps with each step",
  ],
  wordsTitle: "Discover. Decide. Do.",
  words: [
    { word: "Discover", meaning: "What data there is, where it is, and with whom." },
    { word: "Decide", meaning: "What to do, when to do it, and who will do it." },
    { word: "Do", meaning: "Confirm that it is done." },
  ],
  weekly: {
    title: "It is not a one-time job. It is weekly work.",
    text: "Discover, Decide and Do come round every week. Like the books and the accounts, data needs regular hygiene. IT cannot do it alone. A system that stands apart from the IT team keeps it going. VERIDIAN is that system. It is built for the firm, and the firm brings it to the client.",
  },
  whyTitle: "How CA / CS / auditor / lawyer firms can help clients to Discover. Decide. Do.",
  whyLead: "DPDP asks clients for regular care of the personal data they hold. Many clients may look for a trusted professional to guide and confirm it.",
  why: [
    { title: "The duties come round regularly", text: "Notices, consents, requests and records are not a one-time filing. They need a steady routine." },
    { title: "An independent eye can help", text: "Some clients may like a third party to read the work and confirm it." },
    { title: "The firm is often a trusted third party", text: "Many clients already turn to their CA / CS / auditor / lawyer firm for books, filings and advice. Data hygiene is a natural next step." },
    { title: "A second view can be welcome", text: "A person outside the team that holds the data can help note what was found, decided and done." },
    { title: "Evidence and sign-off help", text: "A dated record shows who did what, and when. The firm gives the professional judgement. VERIDIAN keeps the record." },
  ],
  evolveTitle: "How it can evolve a practice and add another service",
  evolveLead: "The weekly routine fits the way a firm already serves clients. It can sit beside audit, filing and advisory work as one more service.",
  evolve: [
    { title: "A recurring service", text: "DPDP data hygiene comes round every week. A firm can offer it as a regular service, monthly or yearly, like its other ongoing work." },
    { title: "A new fee line for each client", text: "The firm sets its own fee with each client. VERIDIAN's own plans are priced by the number of clients, on the Pricing page.", link: { label: "See Pricing", href: "/pricing/" } },
    { title: "Built on relationships the firm already has", text: "Where a client already trusts the firm, the first talk may be easier. Each client is added by name and followed in one place." },
    { title: "Nothing for IT to build", text: "There is nothing to install and no client system to connect. VERIDIAN records what the firm and the client confirm." },
    { title: "Simple to start", text: "A Firm joins with an e-mail, no password, adds clients one by one, and follows each client's work in one place." },
  ],
  stepsTitle: "How it works in 3 steps",
  steps: [
    { title: "The firm joins", text: "A Firm or an Accountant Partner signs in with an e-mail. No password. Where a client already trusts the firm, the first talk may be easier." },
    { title: "The firm adds clients", text: "Each client is added by name, and the firm follows each one in one place." },
    { title: "Every week", text: "Discover, Decide, Do. Firm and client both see what is done and what is pending. Each job in a client's list shows who has it. Each step leaves a dated record. VERIDIAN stands for VERy INDIAN, and it helps the firm step by step." },
  ],
  partnersTitle: "Two ways to become a Partner",
  partners: [
    { name: "Firm", text: "A CA / CS / auditor / lawyer firm. Runs the weekly work for clients, signs off reports and gives advice." },
    { name: "Accountant Partner", text: "An accountant or bookkeeper who is not a CA. Runs the weekly routine with clients as a reminder and follow-up service." },
  ],
  accountantLine: "Accountant Partners remind clients and follow up every week. A professional confirms every sign-off and every legal point.",
  // The organisation door, as the home page had it before 03d6ddc. Printed only while ORG_DIRECT_ENABLED is true (src/lib/org-direct.mjs).
  orgDoor: { href: "/dpdp-institution/", label: "For organisations", sub: "Company · School · NGO", cta: "Doing it for ourselves →" },
  terms: { before: "By continuing you accept the ", label: "Terms of Service", href: "/terms/", after: "." },
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** The home page's generated region, as HTML. Pure: the same copy always gives the same bytes. */
export function renderHome(c = HOME_COPY, orgDirect = ORG_DIRECT_ENABLED) {
  const L = []
  L.push(`        <section class="hm-hero">`)
  L.push(`          <div class="hm-wrap">`)
  L.push(`            <span class="hm-eyebrow">${esc(c.eyebrow)}</span>`)
  L.push(`            <h1 class="chooser-title">${esc(c.h1)}</h1>`)
  L.push(`            <p class="hm-lead">${esc(c.lead)}</p>`)
  L.push(`            <p class="hm-lead">${esc(c.lead2)}</p>`)
  L.push(`            <p class="hm-cta hm-cta-row"><a class="btn hm-cta-btn" href="${c.cta.href}">${esc(c.cta.label)}</a> <a class="hm-cta2" href="${c.cta2.href}">${esc(c.cta2.label)}</a></p>`)
  if (orgDirect) L.push(`            <p class="hm-cta"><a class="choice" href="${c.orgDoor.href}"><span>${esc(c.orgDoor.label)}</span> <strong>${esc(c.orgDoor.sub)}</strong> <i>${esc(c.orgDoor.cta)}</i></a></p>`)
  L.push(`            <p class="hm-cta-note">${esc(c.ctaNote)}</p>`)
  L.push(`            <p class="hm-signin"><a href="${c.salesLink.href}">${esc(c.salesLink.label)}</a></p>`)
  L.push(`            <p class="hm-notice">${esc(c.terms.before)}<a href="${c.terms.href}">${esc(c.terms.label)}</a>${esc(c.terms.after)}</p>`)
  L.push(`            <div class="hm-under">`)
  for (const u of c.under) L.push(`              <span>${esc(u)}</span>`)
  L.push(`            </div>`)
  L.push(`            <p class="hm-signin"><a href="${c.signIn.href}">${esc(c.signIn.label)}</a></p>`)
  L.push(`          </div>`)
  L.push(`        </section>`)
  L.push(``)
  L.push(`        <div class="hm-strip">`)
  L.push(`          <div class="hm-wrap">`)
  for (const s of c.strip) L.push(`            <span>${esc(s)}</span>`)
  L.push(`          </div>`)
  L.push(`        </div>`)
  L.push(``)
  L.push(`        <section class="hm-sec hm-ddd" aria-labelledby="ddd-title">`)
  L.push(`          <div class="hm-wrap">`)
  L.push(`            <h2 id="ddd-title">${esc(c.wordsTitle)}</h2>`)
  L.push(`            <ol class="hm-words">`)
  c.words.forEach((w, i) => L.push(`              <li class="hm-word hm-word-${i + 1}"><b>${esc(w.word)}</b><span>${esc(w.meaning)}</span></li>`))
  L.push(`            </ol>`)
  L.push(`            <p class="hm-weekly"><b>${esc(c.weekly.title)}</b> ${esc(c.weekly.text)}</p>`)
  L.push(`          </div>`)
  L.push(`        </section>`)
  L.push(``)
  L.push(`        <section class="hm-sec hm-why" id="why" aria-labelledby="why-title">`)
  L.push(`          <div class="hm-wrap">`)
  L.push(`            <h2 id="why-title">${esc(c.whyTitle)}</h2>`)
  L.push(`            <p class="hm-sec-lead">${esc(c.whyLead)}</p>`)
  L.push(`            <ul class="hm-cards">`)
  for (const w of c.why) L.push(`              <li><h3>${esc(w.title)}</h3><p>${esc(w.text)}</p></li>`)
  L.push(`            </ul>`)
  L.push(`          </div>`)
  L.push(`        </section>`)
  L.push(``)
  L.push(`        <section class="hm-sec hm-evolve" id="evolve" aria-labelledby="evolve-title">`)
  L.push(`          <div class="hm-wrap">`)
  L.push(`            <h2 id="evolve-title">${esc(c.evolveTitle)}</h2>`)
  L.push(`            <p class="hm-sec-lead">${esc(c.evolveLead)}</p>`)
  L.push(`            <ul class="hm-cards">`)
  for (const e of c.evolve) L.push(`              <li><h3>${esc(e.title)}</h3><p>${esc(e.text)}${e.link ? ` <a href="${e.link.href}">${esc(e.link.label)}</a>` : ""}</p></li>`)
  L.push(`            </ul>`)
  L.push(`            <p class="hm-cta"><a class="btn hm-cta-btn" href="${c.cta.href}">${esc(c.cta.label)}</a></p>`)
  L.push(`          </div>`)
  L.push(`        </section>`)
  L.push(``)
  L.push(`        <section class="hm-sec hm-steps-bg" id="how" aria-labelledby="how-title">`)
  L.push(`          <div class="hm-wrap">`)
  L.push(`            <h2 id="how-title">${esc(c.stepsTitle)}</h2>`)
  L.push(`            <ol class="hm-arrows">`)
  c.steps.forEach((s) => L.push(`              <li><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`))
  L.push(`            </ol>`)
  L.push(`          </div>`)
  L.push(`        </section>`)
  L.push(``)
  L.push(`        <section class="hm-sec hm-firms" aria-labelledby="partners-title">`)
  L.push(`          <div class="hm-wrap">`)
  L.push(`            <h2 id="partners-title">${esc(c.partnersTitle)}</h2>`)
  L.push(`            <div class="hm-firms-grid hm-two">`)
  for (const p of c.partners) L.push(`              <div><b>${esc(p.name)}</b> ${esc(p.text)}</div>`)
  L.push(`            </div>`)
  L.push(`            <p class="hm-firms-lead">${esc(c.accountantLine)}</p>`)
  L.push(`            <p class="hm-cta"><a class="btn hm-cta-btn" href="${c.cta.href}">${esc(c.cta.label)}</a></p>`)
  L.push(`          </div>`)
  L.push(`        </section>`)
  return L.join("\n")
}

export const HOME_BEGIN = "<!-- BEGIN generated: home-firm-first -->"
export const HOME_END = "<!-- END generated: home-firm-first -->"

/** index.html with the generated region replaced by renderHome(). Throws if the markers are missing or not in order. */
export function applyHome(html, c = HOME_COPY, orgDirect = ORG_DIRECT_ENABLED) {
  const a = html.indexOf(HOME_BEGIN)
  const b = html.indexOf(HOME_END)
  if (a < 0 || b < a) throw new Error("index.html: the home-firm-first markers are missing or out of order")
  return `${html.slice(0, a + HOME_BEGIN.length)}\n${renderHome(c, orgDirect)}\n        ${html.slice(b)}`
}
