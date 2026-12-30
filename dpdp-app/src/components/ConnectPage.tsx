// Project: DPDP  Date: 2026-12-26
// Purpose: "Add to Claude". Opened from the app it explains how to add the connector; opened by Claude (with #req=...) it
// asks the signed-in person to Allow or not. No prices and no upgrade messages belong on this page.
import { humanCheckOptions } from "../lib/human-check"
import { useEffect, useState, type FormEvent } from "react"
import type { DpdpClient } from "@/lib/client"
import { addToClaudeUrl, allow, connectorUrl, myOrganisations, postApprove, requestFromHash, signedInEmail, type Org } from "@/lib/connector"
import { Card } from "./Screens"
import { GuidedError } from "./GuidedError"

const lead = { fontSize: 15, color: "var(--dpdp-ink2)", margin: "0 0 16px" } as const
const quiet = { fontSize: 13, color: "var(--dpdp-ink3)", margin: "14px 0 0" } as const
const primary = { background: "var(--dpdp-v)", fontSize: 16, fontWeight: 700, padding: "12px 22px", borderRadius: 12, display: "inline-block" } as const
const field = { border: "1px solid var(--dpdp-ink3)", borderRadius: 10, padding: "10px 12px", fontSize: 15, width: "100%", marginBottom: 10, background: "transparent", color: "var(--dpdp-ink)" } as const
const choice = { display: "block", textAlign: "left", fontSize: 14, color: "var(--dpdp-ink)", margin: "0 0 8px" } as const

export function ConnectPage({ client }: { client: DpdpClient }) {
  // Read once, then taken out of the address bar.
  const [req] = useState(() => requestFromHash(window.location.hash))
  useEffect(() => {
    if (req) window.history.replaceState(null, "", window.location.pathname)
  }, [req])
  return req ? <AllowScreen client={client} req={req} /> : <Setup />
}

function Setup() {
  const [ready, setReady] = useState<boolean | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    fetch("/.well-known/oauth-authorization-server").then((r) => setReady(r.ok), () => setReady(false))
  }, [])
  const address = connectorUrl(window.location.origin)
  return (
    <Card icon="🤖" title="Add VERIDIAN DPDP to Claude">
      <p style={lead}>Ask Claude what is late, who to chase, or to prepare an update. You decide anything with legal weight on your own page.</p>
      {ready === false && <p style={lead} role="status"><strong>This is not switched on yet.</strong> Please try again later.</p>}
      {ready && (
        <>
          <p><a className="text-white" style={primary} href={addToClaudeUrl(window.location.origin)} target="_blank" rel="noopener noreferrer">Add to Claude</a></p>
          <ol style={{ ...lead, textAlign: "left", paddingLeft: 22, listStyle: "decimal" }}>
            <li>Press Add to Claude. If Claude does not open the form, go to Settings, then Connectors, then Add custom connector, and paste the address below.</li>
            <li>Press Connect. You come back here, sign in with your e-mail code and press Allow.</li>
            <li>Ask Claude, for example: "What is late, and who should I chase?"</li>
          </ol>
          <p style={{ fontFamily: "monospace", wordBreak: "break-all", fontSize: 13 }}>{address}</p>
          <button type="button" style={{ fontSize: 13, textDecoration: "underline" }} onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true), () => {})}>
            {copied ? "Copied" : "Copy the address"}
          </button>
        </>
      )}
      <p style={quiet}>What Claude reads goes to Anthropic, the company that runs it. To disconnect, open your page, find "Claude connector" under Your AI links and switch it off.</p>
      <p style={quiet}><a href="/app/">Back to your page</a></p>
    </Card>
  )
}

type Step = "loading" | "email" | "code" | "choose" | "gone"

function AllowScreen({ client, req }: { client: DpdpClient; req: string }) {
  const [step, setStep] = useState<Step>("loading")
  const [returnsTo, setReturnsTo] = useState("")
  const [email, setEmail] = useState("")
  const [signedInAs, setSignedInAs] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [orgs, setOrgs] = useState<Org[]>([])
  const [orgId, setOrgId] = useState("")
  const [edits, setEdits] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function loadOrgs() {
    try {
      const list = await myOrganisations(client)
      setSignedInAs(await signedInEmail(client))
      setOrgs(list)
      setOrgId(list[0]!.id)
      setStep("choose")
    } catch (e) {
      setError((e as Error).message)
      setStep("email")
    }
  }

  useEffect(() => {
    void (async () => {
      const looked = await postApprove({ req, action: "look" })
      if (!looked.ok || !looked.data.returnsTo) return setStep("gone")
      setReturnsTo(looked.data.returnsTo)
      const { data } = await client.auth.getSession()
      if (data.session) await loadOrgs()
      else setStep("email")
    })()
    // Once per request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const r = await client.auth.signInWithOtp({ email: email.trim(), options: await humanCheckOptions() })
      if (r.error) throw new Error(r.error.message)
      setStep("code")
    })
  }
  const verify = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const r = await client.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" })
      if (r.error) throw new Error("That passcode did not work. Check it, or start again.")
      await loadOrgs()
    })
  }
  const approve = () => void run(async () => window.location.assign(await allow(client, req, orgId, edits)))
  const deny = () => void run(async () => {
    const r = await postApprove({ req, action: "deny" })
    if (!r.data.redirect) throw new Error("This request has expired.")
    window.location.assign(r.data.redirect)
  })

  if (step === "loading") return <Card icon="⏳" title="One moment"><p style={lead}>Checking the request.</p></Card>
  if (step === "gone") return <Card icon="⚠️" title="This request has expired"><p style={lead}>Go back to Claude and press Connect again.</p></Card>
  return (
    <Card icon="🔐" title="Connect an assistant to VERIDIAN DPDP">
      <p style={lead}>Continue only if you just pressed Connect in your own assistant. It will return to <strong>{returnsTo}</strong>.</p>
      {error && <GuidedError message={error} inline />}
      {step === "email" && (
        <form onSubmit={send}>
          <p style={lead}>Sign in with your e-mail.</p>
          <input style={field} type="email" required autoComplete="email" aria-label="Your e-mail" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" className="text-white" style={primary} disabled={busy}>Send me a code</button>
        </form>
      )}
      {step === "code" && (
        <form onSubmit={verify}>
          <p style={lead}>Type the passcode from the e-mail here. (Use the code, not the link, so this page stays open.)</p>
          <input style={field} inputMode="numeric" required autoComplete="one-time-code" aria-label="Passcode" value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="submit" className="text-white" style={primary} disabled={busy}>Sign in</button>
        </form>
      )}
      {step === "choose" && (
        <>
          {signedInAs && <p style={lead}>Signed in as <strong>{signedInAs}</strong>.</p>}
          <label style={choice}>Organisation
            <select style={field} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <label style={choice}><input type="radio" name="level" checked={!edits} onChange={() => setEdits(false)} /> Read, report, and prepare drafts that I confirm</label>
          <label style={choice}><input type="radio" name="level" checked={edits} onChange={() => setEdits(true)} /> Also make small edits: a note, a due date, who has a job (each can be undone for 24 hours). It can also send us a product idea, asking you first</label>
          <p style={quiet}>It can read the controls you can see and the roles of the people on them; other people's e-mail addresses are hidden. What it reads goes to the company that runs the assistant. It cannot pay, sign, publish or delete. It ends after 30 days, or sooner if you switch it off under Your AI links.</p>
          <p style={{ marginTop: 16 }}>
            <button type="button" className="text-white" style={primary} disabled={busy} onClick={approve}>{busy ? "Connecting…" : "Allow"}</button>{" "}
            <button type="button" style={{ fontSize: 15, padding: "12px 18px" }} disabled={busy} onClick={deny}>Do not allow</button>
          </p>
        </>
      )}
    </Card>
  )
}
