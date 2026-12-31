import { useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react"
import type { ObligationRow, ViewerContext } from "@/lib/dpdp-onepage/view-model"
import {
  ACTION_LABEL, CONTACT_KINDS, NOTE_MAX, charCount, checkDue, checkEmail, checkNote, checkReason, dayOf, dueBounds, moreButtonId, notApplicableCautions, offeredActions, requiredTodayWarning,
  type ContactKind, type JobActionHandlers, type JobActionKind,
} from "@/lib/dpdp-onepage/job-actions"
import { GuidedError } from "@/components/GuidedError"

// The four things a person can do to one job besides saying Yes: add a note, give it to someone, change its date, say it doesn't apply.
// (owner, 2026-09-30). The database decides who may (drizzle/0605 + 0666); this only offers what it will accept, checks in plain words before
// it asks, and shows the database's own plain-English refusal inline, in the panel, without closing it. Nothing here writes on its own: each
// form ends in an explicit button, and the parent re-reads the page after a success so the row shows the real, stored result.

const label: CSSProperties = { display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--dpdp-ink2)", marginBottom: 4 }
const field: CSSProperties = { width: "100%", border: "1.4px solid var(--dpdp-line)", borderRadius: 10, padding: "8px 10px", fontSize: 13.5, fontFamily: "inherit", color: "var(--dpdp-ink)", background: "#fff" }
const help: CSSProperties = { fontSize: 12, color: "var(--dpdp-ink2)", marginTop: 4 }
const caution: CSSProperties = { background: "var(--dpdp-aL)", color: "#7A4E00", fontSize: 13, fontWeight: 600 }

/** The small "More" button in a row's last cell. Its name says WHICH job, because a list of thirty identical "More" buttons is unusable by ear. */
export function MoreButton({ open, count, onClick, rowId, what, busy }: { open: boolean; count: number; onClick: () => void; rowId: string; what: string; busy: boolean }) {
  if (count === 0) return null
  return (
    <button
      id={moreButtonId(rowId)} type="button" onClick={onClick} disabled={busy} aria-expanded={open} aria-controls={`job-actions-${rowId}`}
      aria-label={`${open ? "Close" : "More"} actions for ${what}`}
      className="rounded-lg font-semibold whitespace-nowrap"
      style={{ fontSize: 11.5, padding: "7px 11px", background: open ? "var(--dpdp-vL)" : "#fff", color: "var(--dpdp-v)", border: "1.4px solid var(--dpdp-line)", opacity: busy ? 0.6 : 1 }}
    >
      {open ? "Close" : "More ▾"}
    </button>
  )
}

/** The panel under a row: a tab per available action, then that action's form. */
export function JobActionsPanel({
  row, viewer, handlers, allRows, now, onDone, onBusy, initial,
}: {
  row: ObligationRow; viewer: ViewerContext; handlers: JobActionHandlers; allRows: ObligationRow[]; now: Date; initial?: JobActionKind
  onDone: (saved: string) => void; onBusy: (busy: boolean) => void
}) {
  const kinds = offeredActions(row, viewer, handlers)
  const [kind, setKind] = useState<JobActionKind>(initial && kinds.includes(initial) ? initial : kinds[0] ?? "note")
  if (kinds.length === 0) return null
  const active = kinds.includes(kind) ? kind : kinds[0]
  const tabId = (k: JobActionKind) => `job-tab-${row.id}-${k}`
  const panelId = `job-panel-${row.id}`

  // The WAI-ARIA tabs pattern: one tab stop, arrows/Home/End move between tabs.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const at = kinds.indexOf(active)
    const next = e.key === "ArrowRight" ? (at + 1) % kinds.length : e.key === "ArrowLeft" ? (at - 1 + kinds.length) % kinds.length : e.key === "Home" ? 0 : e.key === "End" ? kinds.length - 1 : -1
    if (next < 0) return
    e.preventDefault()
    setKind(kinds[next])
    requestAnimationFrame(() => document.getElementById(tabId(kinds[next]))?.focus())
  }

  return (
    <div id={`job-actions-${row.id}`} className="rounded-2xl border p-4" style={{ background: "#FBFBFE", borderColor: "var(--dpdp-line)" }}>
      <div role="tablist" aria-label={`What would you like to do with “${row.what}”?`} onKeyDown={onKeyDown} className="flex gap-1.5 flex-wrap mb-3">
        {kinds.map((k) => (
          <button
            key={k} id={tabId(k)} type="button" role="tab" aria-selected={k === active} aria-controls={panelId} tabIndex={k === active ? 0 : -1} onClick={() => setKind(k)}
            className="rounded-lg font-semibold"
            style={{ fontSize: 12.5, padding: "8px 12px", background: k === active ? "var(--dpdp-v)" : "#fff", color: k === active ? "#fff" : "var(--dpdp-ink2)", border: `1.4px solid ${k === active ? "var(--dpdp-v)" : "var(--dpdp-line)"}` }}
          >
            {ACTION_LABEL[k]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(active)}>
        {active === "note" && handlers.onNote && <NoteForm row={row} onSubmit={handlers.onNote} onDone={onDone} onBusy={onBusy} />}
        {active === "assign" && handlers.onAssign && <AssignForm row={row} me={viewer.me} allRows={allRows} onSubmit={handlers.onAssign} onDone={onDone} onBusy={onBusy} />}
        {active === "due" && handlers.onSetDue && <DueForm row={row} now={now} onSubmit={handlers.onSetDue} onDone={onDone} onBusy={onBusy} />}
        {active === "na" && handlers.onNotApplicable && (
          <NotApplicableForm row={row} viewer={viewer} allRows={allRows} onSubmit={handlers.onNotApplicable} onDone={onDone} onBusy={onBusy} />
        )}
      </div>
    </div>
  )
}

type Check = { ok: true; value: string } | { ok: false; message: string }

/**
 * Runs one submit: plain-English checks first, then the call; a refusal from the database stays on the form. `saved` is the sentence shown on the page
 * afterwards. While it runs, the fields are read-only and the button is aria-disabled -- never `disabled`, which would drop the keyboard's place.
 */
function useSubmit(check: () => Check, run: (value: string) => Promise<void>, onDone: (saved: string) => void, onBusy: (busy: boolean) => void, saved: (value: string) => string) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)
    const c = check()
    if (!c.ok) { setError(c.message); return }
    setBusy(true)
    onBusy(true)
    try {
      await run(c.value)
      onBusy(false)
      onDone(saved(c.value))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
      onBusy(false)
    }
  }
  return { error, busy, submit }
}

function Actions({ busy, doing, done, error, tone }: { busy: boolean; doing: string; done: string; error: string | null; tone?: "danger" }) {
  return (
    <>
      {error && <GuidedError message={error} />}
      <div className="mt-3">
        <button
          type="submit" aria-disabled={busy} className="font-bold text-white"
          style={{ background: tone === "danger" ? "var(--dpdp-r)" : "var(--dpdp-v)", fontSize: 13.5, padding: "10px 16px", borderRadius: 10, opacity: busy ? 0.6 : 1 }}
        >
          {busy ? doing : done}
        </button>
      </div>
    </>
  )
}

type FormProps = { row: ObligationRow; onSubmit: (id: string, value: string) => Promise<void>; onDone: (saved: string) => void; onBusy: (busy: boolean) => void }

function NoteForm({ row, onSubmit, onDone, onBusy }: FormProps) {
  const [text, setText] = useState("")
  const { error, busy, submit } = useSubmit(() => checkNote(text), (v) => onSubmit(row.id, v), onDone, onBusy, () => "Note saved.")
  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor={`note-${row.id}`} style={label}>Your note</label>
      <textarea id={`note-${row.id}`} value={text} onChange={(e) => setText(e.target.value)} readOnly={busy} rows={3} maxLength={NOTE_MAX * 4} placeholder="e.g. The signed agreement is with the CA; we chase again on Friday." style={{ ...field, resize: "vertical" }} />
      <div style={help}>
        {charCount(text.trim())} of {NOTE_MAX}. It goes into the History, where the owner and the people who look after the whole list can read it. It can&rsquo;t be edited or removed afterwards, so leave out passwords, ID numbers and other people&rsquo;s private details.
      </div>
      <Actions busy={busy} doing="Saving…" done="Save note" error={error} />
    </form>
  )
}

function AssignForm({ row, me, allRows, onSubmit, onDone, onBusy }: Omit<FormProps, "onSubmit"> & { me: string; allRows: ObligationRow[]; onSubmit: NonNullable<JobActionHandlers["onAssign"]> }) {
  // DP-35: people already named on this list can be picked, so an address is typed only once.
  const known = [...new Set([me, ...allRows.map((r) => r.by)])].filter((e): e is string => !!e && e.includes("@") && e !== row.by)
  const [email, setEmail] = useState("")
  const [kind, setKind] = useState<ContactKind | "">("")
  const { error, busy, submit } = useSubmit(() => checkEmail(email), (v) => onSubmit(row.id, v, kind || undefined), onDone, onBusy, (v) => `Control given to ${v}.`)
  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor={`assign-${row.id}`} style={label}>Their email address</label>
      <input id={`assign-${row.id}`} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} readOnly={busy} placeholder="their e-mail" list={`people-${row.id}`} style={field} />
      <datalist id={`people-${row.id}`}>{known.map((e) => <option key={e} value={e} />)}</datalist>
      {known.includes(me) && !busy && (
        <button type="button" aria-label="Give it to me" onClick={() => setEmail(me)} style={{ background: "transparent", color: "var(--dpdp-v)", fontSize: 12.5, textDecoration: "underline", marginTop: 4, padding: "4px 0" }}>Me</button>
      )}
      <label htmlFor={`kind-${row.id}`} style={{ ...label, marginTop: 8 }}>Contact type (optional)</label>
      <select id={`kind-${row.id}`} value={kind} onChange={(e) => setKind(e.target.value as ContactKind | "")} style={field}>
        <option value="">Not set</option>
        {CONTACT_KINDS.map(([value, words]) => <option key={value} value={value}>{words}</option>)}
      </select>
      <div style={help}>
        {row.by ? <>It is with <b>{row.by}</b> now. </> : <>Nobody has it yet. </>}
        The person you name can sign in with this address and see the control. It goes into their Monday email once it is their turn to do it.
      </div>
      <Actions busy={busy} doing="Giving…" done="Give this control" error={error} />
    </form>
  )
}

function DueForm({ row, now, onSubmit, onDone, onBusy }: FormProps & { now: Date }) {
  const [value, setValue] = useState(dayOf(row.due))
  const { min, max } = dueBounds(now)
  const inWords = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
  const { error, busy, submit } = useSubmit(() => checkDue(value, now), (v) => onSubmit(row.id, v), onDone, onBusy, (v) => `Date changed to ${inWords(v)}.`)
  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor={`due-${row.id}`} style={label}>New due date</label>
      <input id={`due-${row.id}`} type="date" value={value} min={min} max={max} onChange={(e) => setValue(e.target.value)} readOnly={busy} style={{ ...field, width: "auto" }} />
      <div style={help}>
        It is due {inWords(dayOf(row.due))} now. A new date changes when the control counts as late: in your list, in the Monday emails, and when the reminders to the coordinator and owner start. It doesn&rsquo;t change what the law asks of you.
      </div>
      <Actions busy={busy} doing="Saving…" done="Change the date" error={error} />
    </form>
  )
}

function NotApplicableForm({ row, viewer, allRows, onSubmit, onDone, onBusy }: FormProps & { viewer: ViewerContext; allRows: ObligationRow[] }) {
  const [reason, setReason] = useState("")
  const owner = viewer.kind === "owner"
  const warnings = [requiredTodayWarning(row), ...notApplicableCautions(row, viewer, allRows)].filter((w): w is string => !!w)
  const { error, busy, submit } = useSubmit(
    () => checkReason(reason),
    (v) => onSubmit(row.id, v),
    onDone,
    onBusy,
    () => "Marked as not applicable.",
  )
  return (
    <form onSubmit={submit} noValidate>
      {warnings.map((w) => <div key={w} className="rounded-xl px-3 py-2 mb-3" style={caution}>{w}</div>)}
      <label htmlFor={`na-${row.id}`} style={label}>Why doesn&rsquo;t this apply{owner ? " to your organisation" : " to you"}?</label>
      <textarea id={`na-${row.id}`} value={reason} onChange={(e) => setReason(e.target.value)} readOnly={busy} rows={3} maxLength={NOTE_MAX * 4} placeholder="e.g. We have no cameras at any of our premises." style={{ ...field, resize: "vertical" }} />
      <p className="mt-2.5" style={{ fontSize: 13, color: "var(--dpdp-ink)", margin: 0 }}>It is recorded in the History with your name and this reason, and it cannot be undone from this page.</p>
      <Actions busy={busy} doing="Saving…" done="It doesn't apply" error={error} tone="danger" />
    </form>
  )
}
