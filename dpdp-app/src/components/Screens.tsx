import { useKeptState } from "@/lib/kept-state"
import { FIRM_HERO } from "@/lib/price-config.mjs"
import { useState, type FormEvent, type ReactNode } from "react"
import "./onepage/dpdp-onepage-tokens.css"
import { SIGNIN_BENEFITS } from "@/lib/signin-benefits"
import { clientsLine, yearlyClientsLine, yearlyLadderLine, firmPlan, formatRupees, ladderLine, yearlyPerClientLine } from "@/lib/billing-state"
import { EarningsCalculator } from "./EarningsCalculator"
import { TermsCheckbox, TermsWhy } from "./TermsBox"
import { PhoneField } from "./PhoneField"
import { BOX_K2 } from "@/lib/terms"
import type { PlanWirePayload, ProfessionalBody } from "@/lib/rpc-types"
import { GuidedError } from "@/components/GuidedError"
import { JourneySteps } from "./JourneySteps"
import { ORG_DIRECT_ENABLED, sendToPartnerDoor } from "@/lib/org-direct.mjs"
import { AppointmentModeSelect, APPOINTMENT_MODE_MISSING } from "./AppointmentModeSelect"

export function Card({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  return (
    <div className="dpdp-onepage min-h-screen">
      <div className="max-w-[560px] mx-auto px-5 py-14">
        <div className="rounded-[22px] border p-8 text-center" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>{icon}</div>
          <h1 style={{ fontFamily: "Sora, sans-serif", fontSize: 24, fontWeight: 700, margin: "0 0 8px", color: "var(--dpdp-ink)" }}>{title}</h1>
          {children}
        </div>
      </div>
    </div>
  )
}

const linkButton = { background: "transparent", color: "var(--dpdp-ink3)", fontSize: 13.5, padding: "11px 10px", textDecoration: "underline" } as const
const primaryButton = { background: "var(--dpdp-v)", fontSize: 15, padding: "13px 22px", borderRadius: 14 } as const
const lead = { fontSize: 15, color: "var(--dpdp-ink2)", margin: "0 auto 18px", maxWidth: "40ch" } as const

function InlineError({ message }: { message: string | null }) {
  if (!message) return null
  return <GuidedError message={message} />
}

// One email field + one button. The sign-in screen and the expired-link
// screen (when the address isn't known on this device) are this same form
// with different words around it.
function EmailForm({ buttonLabel, busy, error, onSubmit }: { buttonLabel: string; busy: boolean; error: string | null; onSubmit: (email: string) => void }) {
  const [email, setEmail] = useState("")
  const [slip, setSlip] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    const v = email.trim()
    // Checked here, not by the browser's own pop-up, so the person gets the same guide as everywhere else.
    if (!v) { setSlip("An email address is required"); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { setSlip("That does not look like an email address"); return }
    setSlip(null)
    onSubmit(v)
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 items-stretch text-left">
      <label htmlFor="email" style={{ fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)" }}>Your email</label>
      <input
        id="email" name="email" type="email" required autoComplete="email" autoFocus
        value={email} onChange={(e) => { setEmail(e.target.value); setSlip(null) }} disabled={busy}
        className="rounded-xl border px-3.5 py-3"
        style={{ borderColor: "var(--dpdp-line)", fontSize: 15, color: "var(--dpdp-ink)", background: "#fff" }}
      />
      <button type="submit" disabled={busy} className="font-bold text-white" style={{ ...primaryButton, opacity: busy ? 0.6 : 1 }}>
        {busy ? "Sending…" : buttonLabel}
      </button>
      <InlineError message={slip ?? error} />
    </form>
  )
}

/**
 * The first screen: sign in, or start free (the e-mail address is all it takes; membership is decided after sign-in). Every line is a fact the product
 * states elsewhere (data/veridian-facts.yaml, the pricing page): nothing here is a promise that is not already published.
 */

export function SignIn({ onSubmit, busy, error }: { onSubmit: (email: string) => void; busy: boolean; error: string | null }) {
  return (
    <div className="dpdp-onepage min-h-screen">
      <div className="max-w-[780px] mx-auto px-4 py-8 sm:py-14">
        <section aria-labelledby="signin-title" className="rounded-[22px] border p-5 sm:p-9" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
          {/* phones: the step mark sits above the price line, so the name stays inside the card */}
          <div className="flex flex-col-reverse items-start gap-3 mb-4 sm:flex-row sm:justify-between">
            <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "var(--dpdp-v)" }}>For CA / CS / auditor / lawyer firms: {FIRM_HERO} Their clients and staff pay nothing.</p>
            <BrandMark />
          </div>
          <p style={{ display: "inline-block", margin: "0 0 12px", padding: "5px 12px", borderRadius: 999, background: "var(--dpdp-line2)", color: "var(--dpdp-ink2)", fontSize: 13, fontWeight: 600 }}>For CA / CS firms, business owners and compliance leads</p>
          <h1 id="signin-title" style={{ fontFamily: "Sora, sans-serif", fontSize: 30, lineHeight: 1.15, fontWeight: 700, margin: "0 0 18px", color: "var(--dpdp-ink)" }}>Sign in or start free</h1>
          <ul className="grid gap-x-6 gap-y-2.5 mb-6 sm:grid-cols-2" style={{ listStyle: "none", padding: 0, margin: "0 0 24px" }}>
            {SIGNIN_BENEFITS.map((b) => (
              <li key={b.text} className="flex gap-2.5 items-start" style={{ fontSize: 15, color: "var(--dpdp-ink2)" }}>
                <span aria-hidden="true" style={{ fontSize: 18, lineHeight: "22px" }}>{b.icon}</span>
                <span>{b.text}</span>
              </li>
            ))}
          </ul>
          <div className="max-w-[460px]">
            <EmailForm buttonLabel="Email me a sign-in link" busy={busy} error={error} onSubmit={onSubmit} />
            <p style={{ fontSize: 13.5, color: "var(--dpdp-ink3)", margin: "12px 0 0" }}>No password. We use your email to sign you in and to send your invoices.</p>
          </div>
          <p style={{ fontSize: 12.5, color: "var(--dpdp-ink3)", margin: "20px 0 0", paddingTop: 14, borderTop: "1px solid var(--dpdp-line)" }}>Built for India&rsquo;s DPDP Act. We do not certify compliance.</p>
        </section>
      </div>
    </div>
  )
}

export type ResendState = "idle" | "sending" | "sent"

/** The Veridian DPDP mark, top right of the sign-in pop-up (the same wordmark as the site and the e-mails). */
export function BrandMark() {
  return (
    <a href="/" aria-label="Veridian DPDP" style={{ display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none", fontFamily: "Sora, sans-serif", fontWeight: 700, fontSize: 15, letterSpacing: "0.02em", color: "var(--dpdp-ink)", whiteSpace: "nowrap" }}>
      {/* step mark on a white plate; 48px high (owner approved 30 Dec 2026) */}
      <img src="/step-mark.png" alt="" width={52} height={48} style={{ borderRadius: 8, display: "block", background: "#fff" }} />
      <span>VERIDIAN <span style={{ color: "var(--dpdp-v)" }}>DPDP</span></span>
    </a>
  )
}

export function CheckYourEmail({
  email, resend, error, onResend, onUseAnother, onVerify,
}: { email: string; resend: ResendState; error: string | null; onResend: () => void; onUseAnother: () => void; onVerify?: (code: string) => Promise<string | null> }) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [codeError, setCodeError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const clean = code.replace(/\s/g, "")
    if (!/^\d{6,8}$/.test(clean)) { setCodeError("Type the passcode from the email."); return }
    if (!onVerify) return
    setBusy(true)
    setCodeError(null)
    const err = await onVerify(clean)
    if (err) { setCodeError(err); setBusy(false) }
  }
  return (
    <div className="dpdp-onepage min-h-screen">
      <div className="max-w-[480px] mx-auto px-4 py-8 sm:py-14">
        <div role="dialog" aria-labelledby="check-title" className="rounded-[22px] border p-5 sm:p-8" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--dpdp-ink3)", whiteSpace: "nowrap" }}>Check your inbox</p>
            <div className="flex w-full items-center justify-between gap-3 sm:w-auto">
              <BrandMark />
              <button type="button" onClick={onUseAnother} aria-label="Close and use a different email" style={{ background: "transparent", color: "var(--dpdp-ink3)", fontSize: 24, lineHeight: 1, padding: "4px 8px", minWidth: 44, minHeight: 44 }}>×</button>
            </div>
          </div>
          <h1 id="check-title" style={{ fontFamily: "Sora, sans-serif", fontSize: 26, fontWeight: 700, margin: "0 0 10px", color: "var(--dpdp-ink)" }}>Check your email</h1>
          <p style={{ fontSize: 15, color: "var(--dpdp-ink2)", margin: "0 0 20px" }}>
            We sent an email to <b>{email}</b>. Tap a button in it, or type the passcode here.
          </p>
          <form onSubmit={submit} className="flex flex-col gap-3 items-stretch">
            <label htmlFor="passcode" style={{ fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)" }}>Passcode</label>
            <input
              id="passcode" name="passcode" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={10}
              value={code} onChange={(e) => setCode(e.target.value)} disabled={busy} aria-describedby="passcode-help"
              className="rounded-xl border px-3.5 py-3 text-center"
              style={{ borderColor: "var(--dpdp-line)", fontSize: 24, letterSpacing: "0.3em", fontFamily: "ui-monospace, Menlo, Consolas, monospace", color: "var(--dpdp-ink)", background: "#fff" }}
            />
            <button type="submit" disabled={busy || !onVerify} className="font-bold text-white" style={{ ...primaryButton, opacity: busy ? 0.6 : 1 }}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <InlineError message={codeError} />
          </form>
          <div className="flex flex-col gap-1.5 items-center mt-4">
            <button type="button" disabled={resend === "sending"} onClick={onResend} className="font-bold" style={{ background: "transparent", color: "var(--dpdp-v)", fontSize: 14, padding: "11px 12px", textDecoration: "underline", minHeight: 44 }}>
              {resend === "sending" ? "Sending…" : "Send me a new code"}
            </button>
            {resend === "sent" && <p role="status" style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink)" }}>Sent — check your email again.</p>}
            <InlineError message={error} />
            <p id="passcode-help" style={{ margin: 0, fontSize: 13, color: "var(--dpdp-ink3)", textAlign: "center" }}>Did not arrive after a minute? Check spam, or send a new code.</p>
            <button type="button" onClick={onUseAnother} style={linkButton}>Use a different email</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// Landed here from a link that no longer works (Supabase's own 24h cap on
// magic links is shorter than the 48h WO-DPDP-011 promises). One click gets
// a fresh one when the address is known on this device; otherwise ask.
export function LinkExpired({
  email, expired, busy, error, onSend, onUseAnother,
}: { email: string | null; expired: boolean; busy: boolean; error: string | null; onSend: (email: string) => void; onUseAnother: () => void }) {
  return (
    <Card icon="⌛" title={expired ? "That sign-in link has stopped working" : "That sign-in link didn’t work"}>
      <p style={lead}>
        {expired ? "Sign-in links stop working after a day. " : ""}
        Press the button and we&rsquo;ll send you a fresh one{email ? <> to <b>{email}</b></> : null}.
      </p>
      {email ? (
        <div className="flex flex-col gap-2.5 items-center">
          <button type="button" disabled={busy} onClick={() => onSend(email)} className="font-bold text-white" style={{ ...primaryButton, opacity: busy ? 0.6 : 1 }}>
            {busy ? "Sending…" : "Send me a new link"}
          </button>
          <InlineError message={error} />
          <button type="button" onClick={onUseAnother} style={linkButton}>Use a different email</button>
        </div>
      ) : (
        <EmailForm buttonLabel="Send me a new link" busy={busy} error={error} onSubmit={onSend} />
      )}
    </Card>
  )
}

export function Loading() {
  return (
    <Card icon="⏳" title="Loading your page">
      <p style={{ fontSize: 15, color: "var(--dpdp-ink2)", margin: 0 }}>One moment.</p>
    </Card>
  )
}

/**
 * A signed-in visitor with no organisation yet (WO-DPDP-015). The landing
 * pages' "Start free" lands here: name the organisation, say which edition,
 * and the visitor becomes its owner with the library's jobs opened. Someone
 * who was invited by an owner is told what to ask for instead.
 */
export type OpenAccountExtra = {
  professionalBody: ProfessionalBody | null; registrationNo: string; billingContactEmail: string
  /** Optional details typed on the opening page (any may be empty); sent after the account opens and never blocking. */
  profile: Record<string, string>
  practitionerDeclared: boolean
  /** How the officer typed above was appointed; empty when no officer was typed. */
  appointmentMode: string
  /** The K2 box: always true when onCreate is called (the button waits for it); the database refuses the sign-up without it as well. */
  termsAccepted: boolean
}

type PracticeKind = "ca" | "cs" | "cost" | "legal" | "audit" | "other"
const PRACTICE_KINDS: Array<{ key: PracticeKind; label: string; body: ProfessionalBody; declared: boolean }> = [
  { key: "ca", label: "CA firm (Chartered Accountants)", body: "ICAI", declared: true },
  { key: "cs", label: "CS firm (Company Secretaries)", body: "ICSI", declared: true },
  { key: "cost", label: "Cost accountant firm", body: "ICMAI", declared: true },
  { key: "legal", label: "Legal firm", body: "other", declared: false },
  { key: "audit", label: "Audit firm", body: "other", declared: false },
  { key: "other", label: "Another professional practice", body: "other", declared: false },
]

const OPENING_FIRM_FIELDS: Array<[string, string]> = [["city", "City"], ["gstin", "GSTIN"], ["clientsEstimate", "About how many clients"], ["contactPerson", "Contact person"], ["phone", "Phone"]]
const OPENING_INSTITUTION_FIELDS: Array<[string, string]> = [["legalName", "Legal name"], ["city", "City"], ["gstin", "GSTIN"], ["contactPerson", "Contact person"], ["phone", "Phone"], ["dpoName", "DPO or Grievance Officer name"], ["dpoEmail", "DPO or Grievance Officer e-mail"]]

/**
 * The one calm line about money on the opening screen: no payment now; then the whole ladder, so the step after the trial pack is no surprise
 * (the trial pack, then a month or a year at half price). Prices come from dpdp_public_plans, never from here.
 */
function priceLine(plans: PlanWirePayload[] | undefined, product: "firm" | "institution" | null): string | null {
  if (!plans || !product) return null
  const plan = product === "institution" ? plans.find((p) => p.key === "institution") : firmPlan(plans)
  if (!plan) return null
  // A firm pays by the year; only an organisation's own (older) plan still has a monthly price.
  if (plan.yearlyPaise !== undefined) {
    return `After the 30 days: ${yearlyLadderLine({ yearlyPaise: plan.yearlyPaise, packPricePaise: plan.packPricePaise, packDays: plan.packDays })} The whole amount; GST is not charged. ${yearlyClientsLine({ includedClients: plan.includedClients, extraClientYearlyPaise: plan.extraClientYearlyPaise ?? 0 })}`
  }
  const offer = plan.offerLabel
  const ladder = ladderLine(plan)
  const clients = clientsLine(plan)
  const yearlyPerClient = yearlyPerClientLine(plan)
  return `After the 30 days: ${ladder} The whole amount; GST is not charged.${clients ? ` ${clients}` : ""}${yearlyPerClient ? ` ${yearlyPerClient}` : ""}${offer ? ` ${offer} (normally ${formatRupees(plan.listMonthlyPaise)} a month).` : ""}`
}

export function OpenOrganisation({
  email, initialEdition, busy, error, onCreate, onSignOut, onOpenPartner, plans, orgDirect = ORG_DIRECT_ENABLED,
}: {
  /** The organisation-direct switch (src/lib/org-direct.mjs). A prop only so a test can render both values. */
  orgDirect?: boolean
  onOpenPartner?: () => void
  email: string | null
  initialEdition: "firm" | "institution" | null
  busy: boolean
  error: string | null
  onCreate: (name: string, product: "firm" | "institution", extra: OpenAccountExtra) => void
  onSignOut: () => void
  plans?: PlanWirePayload[]
}) {
  const [name, setName] = useKeptState("signup-name", "")
  const [product, setProduct] = useState<"firm" | "institution" | null>(orgDirect ? initialEdition : sendToPartnerDoor(initialEdition, orgDirect) ? null : "firm")
  const [practice, setPractice] = useKeptState<PracticeKind | "">("signup-practice", "")
  // DP-36: three choices first; the rarer kinds are behind "Other professional practice".
  const [otherKind, setOtherKind] = useKeptState("signup-other-kind", false)
  const [registration, setRegistration] = useKeptState("signup-registration", "")
  const [billing, setBilling] = useKeptState("signup-billing", "")
  const [more, setMore] = useKeptState<Record<string, string>>("signup-more", {})
  const [terms, setTerms] = useState(false) // K2: never pre-ticked
  const [mode, setMode] = useState("") // the officer's appointment type: never pre-filled
  const [slip, setSlip] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!product || !terms) return
    const isFirm = product === "firm"
    if (!name.trim()) { setSlip(isFirm ? "Your firm name is required" : "An organisation name is required"); return }
    if (isFirm && !practice) { setSlip("Choose what kind of firm it is"); return }
    setSlip(null)
    const kind = PRACTICE_KINDS.find((k) => k.key === practice)
    const body: ProfessionalBody | "" = kind ? kind.body : ""
    const profile: Record<string, string> = {}
    for (const [k, v] of Object.entries(more)) if (v.trim() !== "") profile[k] = v.trim()
    if (!isFirm && profile.dpoName && profile.dpoEmail && !mode) { setSlip(APPOINTMENT_MODE_MISSING); return }
    onCreate(name.trim(), product, {
      professionalBody: isFirm && body !== "" ? (body as ProfessionalBody) : null, registrationNo: isFirm ? registration.trim() : "", billingContactEmail: billing.trim(),
      profile, practitionerDeclared: isFirm && !!kind?.declared, termsAccepted: true, appointmentMode: isFirm ? "" : mode,
    })
  }
  const money = priceLine(plans, product)
  const partnerDoor = sendToPartnerDoor(initialEdition, orgDirect)
  const optionStyle = { borderColor: "var(--dpdp-line)", fontSize: 14.5, color: "var(--dpdp-ink)", background: "#fff" } as const
  return (
    <Card icon="🏛️" title={product === "firm" ? "Open your professional account" : product === "institution" ? "Open your organisation account" : "Open your account"}>
      {product === "firm" && <JourneySteps current={1} />}
      <p style={lead}>
        {email ? <><b>{email}</b> isn&rsquo;t on any DPDP control yet. </> : null}
        {product === "firm"
          ? "Tell us about your firm and your clients' DPDP files open from here, with you as the owner."
          : product === "institution"
            ? "Tell us who you are and your file of DPDP controls opens straight away, with you as its owner."
            : partnerDoor
              ? "The account below is for a professional firm. An organisation does not need to open one here."
              : "Two doors, two kinds of account. Choose the one that fits."}
      </p>
      {partnerDoor && (
        <p role="note" data-testid="partner-door" style={{ fontSize: 14, color: "var(--dpdp-ink2)", margin: "0 auto 14px", maxWidth: "44ch" }}>
          An organisation joins through a Firm or an Accountant Partner. Please ask your CA / CS / auditor / lawyer to open your account.
          {onOpenPartner && <>{" "}<button type="button" onClick={onOpenPartner} style={{ ...linkButton, padding: 0, display: "inline" }}>Become a Partner</button></>}
        </p>
      )}
      {!product && (
        <div className="flex flex-col gap-2 items-stretch text-left" role="group" aria-label="Choose your account type">
          <button type="button" onClick={() => setProduct("firm")} className="rounded-xl border px-3.5 py-3 text-left" style={optionStyle}>
            <b>For professionals</b><br /><span style={{ fontSize: 13, color: "var(--dpdp-ink3)" }}>CA · CS · Cost accountant · Legal firm · Audit firm. DPDP work done for clients.</span>
          </button>
          {orgDirect && (
            <button type="button" onClick={() => setProduct("institution")} className="rounded-xl border px-3.5 py-3 text-left" style={optionStyle}>
              <b>For organisations</b><br /><span style={{ fontSize: 13, color: "var(--dpdp-ink3)" }}>Company · School · NGO. DPDP work done for itself.</span>
            </button>
          )}
        </div>
      )}
      {product && (
      <form onSubmit={submit} noValidate className="flex flex-col gap-3 items-stretch text-left">
        <label htmlFor="org-name" style={{ fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)" }}>{product === "firm" ? "Firm name" : "Organisation name"}</label>
        <input
          id="org-name" name="org-name" type="text" required maxLength={120} autoComplete="organization" autoFocus
          value={name} onChange={(e) => { setName(e.target.value); setSlip(null) }} disabled={busy}
          className="rounded-xl border px-3.5 py-3"
          style={{ borderColor: "var(--dpdp-line)", fontSize: 15, color: "var(--dpdp-ink)", background: "#fff" }}
        />
        {product === "firm" && (
          <fieldset className="flex flex-col gap-2 border-0 p-0 m-0">
            <legend style={{ fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)", padding: 0, marginBottom: 6 }}>What kind of firm is it?</legend>
            <select id="practice-kind" aria-label="Kind of firm" value={practice === "ca" || practice === "cs" ? practice : otherKind ? "more" : ""}
              onChange={(e) => { setOtherKind(e.target.value === "more"); setPractice(e.target.value === "more" ? "" : (e.target.value as PracticeKind | "")) }} disabled={busy}
              className="rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--dpdp-line)", fontSize: 14.5, color: "var(--dpdp-ink)", background: "#fff" }}>
              <option value="">Choose one</option>
              {PRACTICE_KINDS.slice(0, 2).map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
              <option value="more">Other professional practice</option>
            </select>
            {otherKind && (
              <select aria-label="Which practice" value={practice} onChange={(e) => setPractice(e.target.value as PracticeKind | "")} disabled={busy}
                className="rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--dpdp-line)", fontSize: 14.5, color: "var(--dpdp-ink)", background: "#fff" }}>
                <option value="">Choose one</option>
                {PRACTICE_KINDS.slice(2).map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
              </select>
            )}
            <input id="pro-reg" aria-label="Membership or firm registration number" type="text" maxLength={40} placeholder="Membership or firm registration number (optional)" value={registration}
              onChange={(e) => setRegistration(e.target.value)} disabled={busy} autoComplete="off"
              className="rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--dpdp-line)", fontSize: 14.5, color: "var(--dpdp-ink)", background: "#fff" }} />
            <p style={{ fontSize: 12.5, color: "var(--dpdp-ink3)", margin: 0 }}>This goes on your account&rsquo;s record. It does not change the price, and nobody checks it first.</p>
          </fieldset>
        )}
        {product === "firm" && plans && plans.length > 0 && <EarningsCalculator plans={plans} />}
        <p style={{ fontSize: 13, color: "var(--dpdp-ink2)", margin: "2px 0 0" }}>
          {product === "firm" ? FIRM_HERO : <><b>Nothing to pay now.</b> You get 30 days with everything switched on.{money ? ` ${money}` : ""}</>}
        </p>
        <TermsCheckbox box={BOX_K2} checked={terms} onChange={setTerms} disabled={busy} />
        <button type="submit" disabled={busy || !product || !terms} aria-describedby={terms ? undefined : "terms-why-k2"} className="font-bold text-white" style={{ ...primaryButton, opacity: busy || !product || !terms ? 0.6 : 1 }}>
          {busy ? "Opening…" : product === "firm" ? "Open my firm account" : "Open my organisation"}
        </button>
        <TermsWhy id="terms-why-k2" ticked={terms} />
        <InlineError message={slip ?? error} />
        {/* A4-DP-04: optional details sit below the terms tick and the button, so they never stand between a person and opening the account. */}
        {product && (
          <details>
            <summary style={{ fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)", cursor: "pointer" }}>More about your {product === "firm" ? "firm" : "organisation"} (optional, any time later)</summary>
            <div className="flex flex-col gap-2" style={{ marginTop: 8 }}>
              {(product === "firm" ? OPENING_FIRM_FIELDS : OPENING_INSTITUTION_FIELDS).map(([k, label]) => k === "phone" ? (
                <PhoneField key={k} label={label} value={more[k] ?? ""} disabled={busy} onChange={(v) => setMore((m) => ({ ...m, [k]: v }))}
                  style={{ border: "1px solid var(--dpdp-line)", borderRadius: 12, padding: "12px 14px", fontSize: 14.5, color: "var(--dpdp-ink)", background: "#fff" }} />
              ) : (
                <input key={k} aria-label={label} placeholder={label} type="text" maxLength={160} value={more[k] ?? ""} disabled={busy} autoComplete="off"
                  onChange={(e) => setMore((m) => ({ ...m, [k]: e.target.value }))}
                  className="rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--dpdp-line)", fontSize: 14.5, color: "var(--dpdp-ink)", background: "#fff" }} />
              ))}
              {product === "institution" && <AppointmentModeSelect value={mode} onChange={setMode} disabled={busy} style={{ display: "block", width: "100%", marginTop: 3, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--dpdp-line)", background: "#fff" }} />}
            </div>
          </details>
        )}
        <label htmlFor="billing-contact" style={{ fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)" }}>Who should get payment notes? (optional)</label>
        <input id="billing-contact" type="email" maxLength={120} placeholder="A billing contact e-mail, if not you" value={billing} onChange={(e) => setBilling(e.target.value)} disabled={busy} autoComplete="off"
          className="rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--dpdp-line)", fontSize: 14.5, color: "var(--dpdp-ink)", background: "#fff" }} />
        {orgDirect && <button type="button" onClick={() => setProduct(null)} style={linkButton}>{product === "firm" ? "I am an organisation, not a professional firm" : "I am a professional firm, not an organisation"}</button>}
      </form>
      )}
      <p style={{ fontSize: 13.5, color: "var(--dpdp-ink3)", margin: "18px auto 4px", maxWidth: "44ch" }}>
        Invited by someone else? Ask the owner of your organisation to name this email on a control, then open the link they send.
      </p>
      {onOpenPartner && (
        <p style={{ fontSize: 13.5, color: "var(--dpdp-ink3)", margin: "8px auto 4px", maxWidth: "44ch" }}>
          Want to earn by telling others about VERIDIAN?{" "}
          <button type="button" onClick={onOpenPartner} style={{ ...linkButton, padding: 0, display: "inline" }}>Become a Sales Partner</button>
        </p>
      )}
      <button type="button" onClick={onSignOut} style={linkButton}>Use a different email</button>
    </Card>
  )
}

export function ErrorScreen({ message, onRetry, onSignOut }: { message: string; onRetry: () => void; onSignOut: () => void }) {
  return (
    <Card icon="⚠️" title="We could not open this">
      <GuidedError message={message} inline />
      <div className="flex gap-2.5 items-center justify-center flex-wrap">
        <button type="button" onClick={onRetry} className="font-bold text-white" style={primaryButton}>Try again</button>
        <button type="button" onClick={onSignOut} style={linkButton}>Sign out</button>
      </div>
    </Card>
  )
}
