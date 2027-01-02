import "./onepage/dpdp-onepage-tokens.css"
import { useEffect, useState, useTransition, type FormEvent, type ReactNode } from "react"
import type { CaClient } from "@/lib/api"
import type { MyAccountPayload } from "@/lib/rpc-types"
import { GuidedError } from "@/components/GuidedError"
import { JourneySteps } from "@/components/JourneySteps"
import { FirmDashboard } from "@/components/FirmDashboard"
import { AgeBadge } from "@/components/DashboardParts"
import { ClientAdded, CopyMessageButton, CopySummaryButton } from "@/components/ClientMessage"
import { dropKept, readKept, useKeptState, writeKept } from "@/lib/kept-state"
import { firmRow } from "@/lib/dashboard-rules"
import { riskScore, riskText, type ClientRisk } from "@/lib/followups"
import { ImportClients } from "@/components/ImportClients"

// Plain words for the stored invite state. "Not told yet" until an e-mail really goes (DP-02/DP-03).
const NOT_TOLD = "Not told yet: copy the message"
const OWNER_INVITE_LABEL: Record<string, string> = { created: NOT_TOLD, queued: NOT_TOLD, sent: "Sent", delivered: "Delivered", failed: "Could not be sent: copy the message" }

// WO-DPDP-010 §3 "CA firm view", ported from src/app/dpdp/(app)/ca-clients/
// page.tsx (copy verbatim) onto dpdp_my_clients, plus the two things WO-011
// §4 lists that the Next.js page never had: a "Where it is" column (the
// file's stage, from the RPC) and "+ Add a client" / "Set it up for them"
// (dpdp_create_client_org). "Open" hands the client's org id back to the
// page, which re-reads dpdp_my_page for that org -- the static app's
// equivalent of switchDpdpActiveOrg + router.refresh().

export type ClientContacts = { ownerName?: string; colleagueName?: string; colleagueEmail?: string }
/** Set when the client was added but the names or the colleague were not saved. */
export type AddResult = void | { contactsError: string; retry: (c: ClientContacts) => Promise<void> }
export type NewClient = { name: string; product: "firm" | "institution"; ownerEmail?: string; ownerName?: string; colleagueName?: string; colleagueEmail?: string }

const input = { padding: "11px 13px", border: "1px solid var(--dpdp-line)", borderRadius: 12, fontSize: 14, background: "#fff", width: "100%" } as const
const label = { fontSize: 13, fontWeight: 600, color: "var(--dpdp-ink2)", display: "block", marginBottom: 4 } as const

export function AddClientForm({ onCreate, onCancel, onAdded, refetch }: { onCreate: (c: NewClient) => Promise<AddResult>; onCancel?: () => void; onAdded?: (name: string) => void; refetch: () => Promise<void> }) {
  // A client that was added without its colleague saved: after a refresh, those names must not be carried to the next client.
  useState(() => {
    if (readKept("client-unsaved", false)) for (const k of ["client-unsaved", "client-owner-name", "client-colleague-name", "client-colleague"]) dropKept(k)
  })
  // DP-33: what was typed survives a refresh until the client is added or the form is dismissed.
  const [name, setName] = useKeptState("client-name", "")
  const [product, setProduct] = useKeptState<"firm" | "institution">("client-product", "firm")
  const [ownerEmail, setOwnerEmail] = useKeptState("client-owner", "")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  // DP-39: optional names, and one colleague from the firm.
  const [ownerName, setOwnerName] = useKeptState("client-owner-name", "")
  const [colleagueName, setColleagueName] = useKeptState("client-colleague-name", "")
  const [colleagueEmail, setColleagueEmail] = useKeptState("client-colleague", "")

  const [unsaved, setUnsaved] = useState<Exclude<AddResult, void> | null>(null)

  function retryContacts() {
    if (!unsaved) return
    setError(null)
    startTransition(async () => {
      try {
        await unsaved.retry({ ownerName: ownerName.trim(), colleagueName: colleagueName.trim(), colleagueEmail: colleagueEmail.trim() })
        setUnsaved(null)
        forget()
        await refetch()
        onCancel?.()
      } catch (err) {
        setUnsaved({ ...unsaved, contactsError: err instanceof Error ? err.message : String(err) })
      }
    })
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (unsaved) {
      retryContacts()
      return
    }
    if (!name.trim()) {
      setError("An organisation name is required")
      return
    }
    // DP-04: without an owner nobody could ever get in for this client.
    const owner = ownerEmail.trim()
    if (!owner) {
      setError("The owner’s email is required: it is how they sign in.")
      return
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner)) {
      setError("That does not look like an email address — please fix it.")
      return
    }
    const colleague = colleagueEmail.trim()
    if (colleague && colleague.toLowerCase() === owner.toLowerCase()) {
      setError("The colleague’s email is the same as the owner’s. Give your colleague’s own email, or leave it empty.")
      return
    }
    if (!colleague && colleagueName.trim()) {
      setError("Type your colleague’s email too, or leave the name empty.")
      return
    }
    if (colleague && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(colleague)) {
      setError("That does not look like an email address — please fix it.")
      return
    }
    startTransition(async () => {
      try {
        const added = name.trim()
        const result = await onCreate({ name: added, product, ownerEmail: owner, ownerName: ownerName.trim(), colleagueName: colleagueName.trim(), colleagueEmail: colleague })
        if (result) {
          // The client exists: drop its own entries so it cannot be added twice, keep the names and the colleague.
          setName("")
          setOwnerEmail("")
          for (const k of ["client-name", "client-owner"]) dropKept(k)
          setUnsaved(result)
          writeKept("client-unsaved", true)
          onAdded?.(added)
          await refetch()
          return
        }
        forget()
        onAdded?.(added)
        await refetch()
        onCancel?.()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    })
  }

  function forget() {
    setName("")
    setProduct("firm")
    setOwnerEmail("")
    setOwnerName("")
    setColleagueName("")
    setColleagueEmail("")
    for (const k of ["client-name", "client-product", "client-owner", "client-owner-name", "client-colleague-name", "client-colleague", "client-unsaved"]) dropKept(k)
  }

  return (
    <form onSubmit={submit} noValidate className="rounded-2xl border p-5 flex flex-col gap-3.5 text-left" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
      <div>
        <label htmlFor="client-name" style={label}>Client name</label>
        <input id="client-name" name="client-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} disabled={pending} placeholder="e.g. Mehta Traders" style={input} />
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={label}>What kind of organisation</legend>
        <div className="flex gap-4 flex-wrap" style={{ fontSize: 14, color: "var(--dpdp-ink)" }}>
          <label className="inline-flex gap-1.5 items-center cursor-pointer">
            <input type="radio" name="product" value="firm" checked={product === "firm"} onChange={() => setProduct("firm")} disabled={pending} /> A company, NGO or firm
          </label>
          <label className="inline-flex gap-1.5 items-center cursor-pointer">
            <input type="radio" name="product" value="institution" checked={product === "institution"} onChange={() => setProduct("institution")} disabled={pending} /> A school
          </label>
        </div>
      </fieldset>
      <div>
        <label htmlFor="owner-email" style={label}>Owner&rsquo;s email</label>
        <input id="owner-email" name="owner-email" type="email" autoComplete="off" required value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} disabled={pending} placeholder="owner@client.example" style={input} />
        <div style={{ fontSize: 12.5, color: "var(--dpdp-ink3)", marginTop: 4 }}>They get the list you set up and a &ldquo;looks right — confirm&rdquo; screen on their first visit.</div>
      </div>
      <details open={unsaved ? true : undefined}>
        <summary style={{ fontSize: 13.5, color: "var(--dpdp-v)", cursor: "pointer" }}>Add names and a colleague from your firm (optional)</summary>
        <div className="flex flex-col gap-2 mt-2">
          <input type="text" aria-label="Owner’s name" maxLength={120} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} disabled={pending} placeholder="Owner’s name" style={input} />
          <input type="text" aria-label="Colleague’s name" maxLength={120} value={colleagueName} onChange={(e) => setColleagueName(e.target.value)} disabled={pending} placeholder="Colleague’s name" style={input} />
          <input type="email" aria-label="Colleague’s email" autoComplete="off" value={colleagueEmail} onChange={(e) => setColleagueEmail(e.target.value)} disabled={pending} placeholder="colleague@yourfirm.example" style={input} />
        </div>
      </details>
      {unsaved && <p role="alert" style={{ fontSize: 13.5, color: "var(--dpdp-r)", margin: 0 }}>The client was added, but your colleague and the names were not saved. Check your colleague’s email and try again.</p>}
      {unsaved && <GuidedError message={unsaved.contactsError} />}
      {error && <GuidedError message={error} />}
      <div className="flex gap-2.5 items-center flex-wrap">
        <button type="submit" disabled={pending} className="font-bold text-white" style={{ background: "var(--dpdp-v)", fontSize: 14, padding: "11px 18px", borderRadius: 12, opacity: pending ? 0.6 : 1 }}>
          {unsaved ? "Try the colleague again" : pending ? "Adding…" : "Add a client"}
        </button>
        {onCancel && (
          <button type="button" disabled={pending} onClick={() => { forget(); onCancel() }} style={{ background: "transparent", color: "var(--dpdp-ink3)", fontSize: 13.5, padding: "11px 10px", textDecoration: "underline" }}>
            Never mind
          </button>
        )}
        <span style={{ fontSize: 12.5, color: "var(--dpdp-ink3)" }}>The whole DPDP list is opened for them at once.</span>
      </div>
    </form>
  )
}

type Rag = { key: "green" | "amber" | "red"; label: string; bg: string; fg: string; bar: string }
const RAGS: Record<Rag["key"], Rag> = {
  green: { key: "green", label: "On track", bg: "var(--dpdp-gL)", fg: "#0F6B2B", bar: "var(--dpdp-g)" },
  amber: { key: "amber", label: "Needs a push", bg: "var(--dpdp-aL)", fg: "#8A5A00", bar: "#F2B53A" },
  red: { key: "red", label: "Needs attention", bg: "var(--dpdp-rL)", fg: "var(--dpdp-r)", bar: "var(--dpdp-r)" },
}
/** Red / amber / green for one client: a signed-off file or 80%+ done is green; under 30% done is red; in between is amber. */
function ragFor(c: CaClient): Rag {
  const pct = c.total ? (c.done / c.total) * 100 : 0
  if (c.whereItIs === "Signed off" || pct >= 80) return RAGS.green
  if (pct < 30) return RAGS.red
  return RAGS.amber
}

/** The path a professional follows for each client, in order, in plain words. */
function HowTo({ clients, onAdd }: { clients: CaClient[]; onAdd: () => void }) {
  const steps: Array<{ title: string; text: string; done: boolean; action?: ReactNode }> = [
    { title: "Add the client", text: "Type the client's name and the owner's email. Then send the owner the sign-in message.", done: clients.length > 0,
      action: <button type="button" onClick={onAdd} className="font-bold text-white" style={{ background: "var(--dpdp-v)", fontSize: 13, padding: "8px 14px", borderRadius: 10 }}>Start with a new client</button> },
    { title: "Pick their kind of business", text: "A company, an NGO or a school. The right DPDP job list is chosen for that kind.", done: clients.length > 0 },
    { title: "The job list is made for you", text: "Every DPDP job is opened at once, each with a date and the law it comes from.", done: clients.length > 0 },
    { title: "Give each job to a person", text: "The client's owner does this: after “Looks right — confirm” they see “Who looks after what?”.", done: clients.some((c) => c.done > 0) },
    { title: "Track it, then sign off", text: "Watch the green, amber and red on this page. When every job is done, the file can be signed off and the report pack downloaded.", done: clients.some((c) => c.whereItIs === "Signed off") },
  ]
  return (
    <section aria-labelledby="howto-h" className="rounded-2xl border p-5 mb-5" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
      <h2 id="howto-h" style={{ fontFamily: "Sora, sans-serif", fontSize: 20, fontWeight: 700, margin: "0 0 4px", color: "var(--dpdp-ink)" }}>How to create DPDP compliance for a client</h2>
      <p style={{ fontSize: 13.5, color: "var(--dpdp-ink2)", margin: "0 0 12px" }}>Five easy steps, the same for every client.</p>
      <ol className="flex flex-col gap-2.5 p-0 m-0">
        {steps.map((st, i) => (
          <li key={st.title} className="flex gap-3 items-start list-none">
            <span className="rounded-full grid place-items-center flex-none font-bold" style={{ width: 28, height: 28, fontSize: 13, background: st.done ? "var(--dpdp-g)" : "var(--dpdp-vL)", color: st.done ? "#fff" : "var(--dpdp-v)" }}>{st.done ? "✓" : i + 1}</span>
            <div className="flex-1 min-w-0">
              <b style={{ fontSize: 14.5, color: "var(--dpdp-ink)" }}>{st.title}</b>
              <div style={{ fontSize: 13, color: "var(--dpdp-ink2)" }}>{st.text}</div>
              {st.action && <div className="mt-1.5">{st.action}</div>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** DP-12: name the owner of a client the firm set up, or a different one, until somebody accepts. */
function OwnerChange({ name, onSave }: { name: string; onSave: (email: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [note, setNote] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  function save(e: FormEvent) {
    e.preventDefault()
    startTransition(async () => {
      try {
        await onSave(email.trim())
        setOpen(false)
        setEmail("")
        setNote("Saved. Now send them the message.")
      } catch (err) {
        setNote(err instanceof Error ? err.message : String(err))
      }
    })
  }
  const link = { background: "transparent", color: "var(--dpdp-v)", fontSize: 13, textDecoration: "underline", padding: "4px 0" } as const
  return (
    <div className="mt-1.5">
      {!open ? (
        <button type="button" aria-label={`Add or change client owner for ${name}`} onClick={() => { setNote(null); setOpen(true) }} style={link}>Add or change client owner</button>
      ) : (
        <form onSubmit={save} noValidate className="flex gap-2 flex-wrap items-center">
          <input type="email" aria-label={`New owner’s email for ${name}`} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} disabled={pending} placeholder="owner@client.example" style={{ ...input, width: 220, padding: "8px 10px" }} />
          <button type="submit" disabled={pending} style={link}>Save</button>
          <button type="button" disabled={pending} onClick={() => setOpen(false)} style={link}>Cancel</button>
        </form>
      )}
      {note && <div role="status" style={{ fontSize: 12.5, color: "var(--dpdp-ink2)" }}>{note}</div>}
    </div>
  )
}

export function CaClients({
  clients, onOpen, onCreate, onBack, refetch, loadRisks, loadAccount, onResend, onSetOwner, ownListPending,
}: {
  /** The firm has not made its own list yet. */
  ownListPending?: boolean
  loadAccount?: () => Promise<MyAccountPayload>
  onResend?: (orgId: string) => Promise<void>
  onSetOwner?: (orgId: string, email: string) => Promise<void>
  loadRisks?: () => Promise<ClientRisk[]>
  clients: CaClient[]
  onOpen: (orgId: string) => void
  onCreate: (c: NewClient) => Promise<AddResult>
  onBack: () => void
  refetch: () => Promise<void>
}) {
  const [adding, setAdding] = useKeptState("client-adding", false)
  const [added, setAdded] = useState<string | null>(null)
  const [resendNote, setResendNote] = useState<string | null>(null)
  const startAdding = () => { setAdded(null); setAdding(true) }
  async function resend(orgId: string) {
    setResendNote(null)
    try {
      await onResend!(orgId)
      await refetch()
      setResendNote("It will be sent again.")
    } catch (e) {
      setResendNote(e instanceof Error ? e.message : String(e))
    }
  }
  // The server sends no "pending since" date for a client yet, so the Age column appears only when a row really has one.
  const showAge = clients.some((c) => firmRow(c).ageDays !== null)
  // Open and late items per client; the column and the urgency order appear only once the counts have arrived.
  const [risks, setRisks] = useState<Map<string, ClientRisk> | null>(null)
  useEffect(() => {
    let cancelled = false
    loadRisks?.().then(
      (list) => { if (!cancelled && Array.isArray(list) && list.length > 0) setRisks(new Map(list.map((r) => [r.orgId, r]))) },
      () => {},
    )
    return () => { cancelled = true }
  }, [loadRisks, clients])
  const ordered = risks ? [...clients].sort((a, b) => riskScore(risks.get(b.org.id)) - riskScore(risks.get(a.org.id))) : clients

  return (
    <div className="dpdp-onepage">
      <div className="max-w-[900px] mx-auto px-5 py-6">
        <div className="flex justify-between items-end gap-3.5 flex-wrap mb-1.5">
          <h1 style={{ fontFamily: "Sora, sans-serif", fontSize: 28, fontWeight: 700, margin: "0 0 6px", color: "var(--dpdp-ink)" }}>My clients</h1>
          <button type="button" onClick={onBack} style={{ background: "transparent", color: "var(--dpdp-ink3)", fontSize: 13.5, padding: "6px 8px", textDecoration: "underline" }}>
            ← Back to my page
          </button>
        </div>
        <p style={{ fontSize: 14.5, color: "var(--dpdp-ink2)", margin: "0 0 20px" }}>
          Every organisation that named you as their CA manager or CA partner.
        </p>
        {clients.length === 0 && <JourneySteps current={3} skipped={ownListPending ? 2 : undefined} />}
        {clients.length > 0 && <FirmDashboard clients={clients} />}
        <HowTo clients={clients} onAdd={startAdding} />
        {added && <ClientAdded name={added} onDone={() => setAdded(null)} />}
        {resendNote && <p role="status" style={{ fontSize: 13.5, color: "var(--dpdp-ink2)", margin: "0 0 10px" }}>{resendNote}</p>}
        {clients.length === 0 ? (
          <div className="rounded-2xl border p-6 text-center mb-4" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)", color: "var(--dpdp-ink3)" }}>
            No clients yet. Add your first one.
          </div>
        ) : (
          <div className="rounded-[22px] border overflow-auto mb-4" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }}>
            <table className="w-full border-collapse" style={{ minWidth: 640 }}>
              <thead>
                <tr>
                  {["Client", "As", "Done", "Where it is", "Next step with", ...(showAge ? ["Age"] : []), ...(risks ? ["Needs attention"] : []), ""].map((h, i) => (
                    <th key={i} className="text-left whitespace-nowrap" style={{ background: "#F8F9FC", color: "var(--dpdp-ink3)", fontSize: 12, fontWeight: 600, padding: 12, borderBottom: "1px solid var(--dpdp-line)" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordered.map((c) => {
                  const pct = c.total ? Math.round((c.done / c.total) * 100) : 0
                  const dash = firmRow(c)
                  return (
                    <tr key={c.org.id}>
                      <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)" }}>
                        <b style={{ fontFamily: "Sora, sans-serif", fontSize: 15, color: "var(--dpdp-ink)" }}>{c.org.name}</b>
                        <div style={{ fontSize: 12, color: "var(--dpdp-ink3)", marginTop: 2 }}>{c.org.product === "institution" ? "School" : "Company or firm"}{c.setUpByMe ? " · you set it up" : ""}</div>
                        {c.ownerInviteState && <div style={{ fontSize: 12, color: "var(--dpdp-ink3)", marginTop: 2 }}>{`Owner invite: ${OWNER_INVITE_LABEL[c.ownerInviteState] ?? NOT_TOLD}`}</div>}
                        {onSetOwner && c.setUpByMe && !c.ownerConfirmedAt && <OwnerChange name={c.org.name} onSave={async (email) => { await onSetOwner(c.org.id, email); await refetch() }} />}
                        {c.ownerInviteState && <div className="mt-1.5 flex gap-2 flex-wrap">
                          <CopyMessageButton name={c.org.name} />
                          {onResend && (c.ownerInviteState === "sent" || c.ownerInviteState === "failed") && <button type="button" onClick={() => void resend(c.org.id)} style={{ background: "transparent", color: "var(--dpdp-v)", fontSize: 13, textDecoration: "underline" }}>Send again</button>}
                        </div>}
                        <div><CopySummaryButton name={c.org.name} done={c.done} total={c.total} signedOff={c.whereItIs === "Signed off"} /></div>
                      </td>
                      <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)", fontSize: 13, color: "var(--dpdp-ink2)", whiteSpace: "nowrap" }}>{c.caSub === "partner" ? "CA partner" : "CA manager"}</td>
                      <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)", fontSize: 13, color: "var(--dpdp-ink2)", whiteSpace: "nowrap" }}><div>{c.done} of {c.total} done ({pct}%)</div>
                        <div className="rounded-full mt-1" style={{ height: 6, width: 120, background: "var(--dpdp-line2)" }} aria-hidden="true"><div className="rounded-full" style={{ height: 6, width: `${pct}%`, background: ragFor(c).bar }} /></div>
                        <span className="inline-block rounded-[20px] mt-1" style={{ fontSize: 11.5, fontWeight: 700, padding: "2px 9px", background: ragFor(c).bg, color: ragFor(c).fg }}>{ragFor(c).label}</span>
                      </td>
                      <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)" }}>
                        <span className="inline-block rounded-[20px]" style={{ fontSize: 11.5, fontWeight: 600, padding: "3px 10px", background: c.whereItIs === "Signed off" ? "var(--dpdp-gL)" : c.whereItIs.startsWith("Waiting") ? "var(--dpdp-aL)" : "var(--dpdp-line2)", color: c.whereItIs === "Signed off" ? "#0F6B2B" : c.whereItIs.startsWith("Waiting") ? "#8A5A00" : "var(--dpdp-ink2)" }}>
                          {c.whereItIs}
                        </span>
                      </td>
                      <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)", fontSize: 13, color: "var(--dpdp-ink2)" }}>{dash.withWhom ?? "Nobody. All done."}</td>
                      {showAge && <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)" }}>{dash.firstPending ? <AgeBadge days={dash.ageDays} bucket={dash.bucket} /> : <span style={{ fontSize: 13 }}>—</span>}</td>}
                      {risks && <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)", fontSize: 13, color: "var(--dpdp-ink2)" }}>{riskText(risks.get(c.org.id))}</td>}
                      <td style={{ padding: 12, borderBottom: "1px solid var(--dpdp-line2)", textAlign: "right" }}>
                        <button type="button" onClick={() => onOpen(c.org.id)} aria-label={`Open ${c.org.name}`} className="font-bold text-white rounded-lg" style={{ background: "var(--dpdp-v)", fontSize: 13, padding: "9px 16px" }}>
                          Open
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {adding ? (
          <AddClientForm onCreate={onCreate} onAdded={setAdded} onCancel={() => setAdding(false)} refetch={refetch} />
        ) : (
          <button type="button" onClick={startAdding} className="font-bold text-white" style={{ background: "var(--dpdp-v)", fontSize: 14, padding: "11px 18px", borderRadius: 12 }}>
            + Add a client
          </button>
        )}
        {/* Hidden, not removed, while one client is being added: the pasted rows and the result list are kept. */}
        <div hidden={adding} style={{ display: adding ? "none" : "contents" }}><ImportClients loadAccount={loadAccount} existing={clients.map((c) => c.org.name)} onCreate={onCreate} refetch={refetch} /></div>
      </div>
    </div>
  )
}
