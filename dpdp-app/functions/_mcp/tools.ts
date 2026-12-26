// Project: DPDP  Date: 2026-12-26
// Purpose: the connector's tools. Each is a thin, strictly checked wrapper over one address of the existing AI link API.
// Rules: nothing here can pay, sign, publish, delete or confirm. Anything with legal weight (and "not applicable") only
// makes a draft that the person confirms in their own signed-in browser.

export type Prop = { type: "string" | "integer" | "boolean"; description: string; enum?: readonly string[]; maxLength?: number; minimum?: number; maximum?: number; pattern?: string }
export type Call = { path: string; body?: unknown }
export type Tool = {
  name: string
  title: string
  description: string
  props: Record<string, Prop>
  required?: string[]
  /** true = needs the "make small edits" permission chosen by the person. */
  edit?: boolean
  /** true = writes something (counts against the daily cap, stopped by the read-only switch). */
  write?: boolean
  call: (a: Record<string, unknown>) => Call
}

const ID: Prop = { type: "string", description: "A job id from dpdp_list_jobs.", pattern: "^[A-Za-z0-9_-]{1,64}$" }
const PAGE: Prop = { type: "integer", description: "Page number, from 1.", minimum: 1, maximum: 1000 }
const FILTERS: Record<string, Prop> = {
  part: { type: "integer", description: "Part of the list, 1 to 7.", minimum: 1, maximum: 7 },
  status: { type: "string", description: "Only jobs in this state.", enum: ["open", "done", "late", "na", "due_today"] },
  late: { type: "boolean", description: "Only late jobs." },
  mine: { type: "boolean", description: "Only the person's own jobs." },
  nobody: { type: "boolean", description: "Only jobs given to nobody." },
  page: PAGE,
}

function query(a: Record<string, unknown>, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams(extra)
  for (const k of ["part", "status", "late", "mine", "nobody", "page"]) if (a[k] !== undefined && a[k] !== false) q.set(k, a[k] === true ? "1" : String(a[k]))
  const s = q.toString()
  return s ? `?${s}` : ""
}
const act = (verb: string, a: Record<string, unknown>, value: unknown): Call => ({ path: "/actions", body: { verb, job_id: a.job_id, value } })

export const DRAFT_VERBS = ["MARK_DONE", "OWNER_CONFIRM", "MANAGER_CHECK", "PARTNER_SIGN", "DELETE", "ADD_PERSON", "REMOVE_PERSON", "CHANGE_SIGNER", "PUBLISH", "EXPORT_PERSONAL_DATA", "MARK_NA", "DRAFT"] as const

export const TOOLS: readonly Tool[] = [
  { name: "dpdp_get_context", title: "Who and which organisation", description: "The organisation, the person's role, what this connection may do and until when.", props: {}, call: () => ({ path: "/context" }) },
  { name: "dpdp_list_jobs", title: "List compliance jobs", description: "The controls this person can see, with due dates and states. 25 per page.", props: FILTERS, call: (a) => ({ path: `/jobs${query(a, { per_page: "25" })}` }) },
  { name: "dpdp_get_job", title: "Open one job", description: "One job in full: what it asks, the law, who has it, its history.", props: { job_id: ID }, required: ["job_id"], call: (a) => ({ path: `/jobs/${a.job_id}` }) },
  { name: "dpdp_get_playbook", title: "How to do the jobs", description: "Plain steps and draft e-mails for the listed jobs.", props: FILTERS, call: (a) => ({ path: `/playbook${query(a, { per_page: "10", format: "json" })}` }) },
  { name: "dpdp_get_law", title: "Read the law behind a job", description: "The provision behind a law code shown on a job.", props: { code: { type: "string", description: "The law code exactly as shown on the job.", pattern: "^(?!\\.\\.?$)[^/\\\\?#]{1,64}$" } }, required: ["code"], call: (a) => ({ path: `/law/${encodeURIComponent(String(a.code))}` }) },
  { name: "dpdp_report", title: "Compliance report", description: "Where the organisation stands.", props: { kind: { type: "string", description: "Which report.", enum: ["summary", "by-person", "by-law", "by-part"] } }, required: ["kind"], call: (a) => ({ path: `/report/${a.kind}` }) },
  { name: "dpdp_history", title: "History", description: "What was done and when, newest first.", props: { page: PAGE }, call: (a) => ({ path: `/history${query(a, { per_page: "25" })}` }) },
  { name: "dpdp_get_register", title: "Read a register", description: "Data map, notices, people, requests, complaints, breaches, public page, processors, groups, proof or plan. Owner, coordinator, Grievance Officer and CA only.", props: { kind: { type: "string", description: "Which register.", enum: ["data-map", "notices", "people", "rights", "grievances", "breach", "public-page", "processors", "groups", "proof", "plan"] } }, required: ["kind"], call: (a) => ({ path: `/register/${a.kind}` }) },
  { name: "dpdp_add_note", title: "Add a note to a job", description: "Writes a note in the job's history. Can be withdrawn for 24 hours.", props: { job_id: ID, text: { type: "string", description: "The note.", maxLength: 1000 } }, required: ["job_id", "text"], edit: true, write: true, call: (a) => act("NOTE", a, { text: a.text }) },
  { name: "dpdp_set_due_date", title: "Change a due date", description: "Changes when a job is due. Can be undone for 24 hours.", props: { job_id: ID, due_on: { type: "string", description: "New date, YYYY-MM-DD.", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } }, required: ["job_id", "due_on"], edit: true, write: true, call: (a) => act("SET_DUE", a, { dueOn: a.due_on }) },
  { name: "dpdp_assign_job", title: "Give a job to a member", description: "Gives a job to someone already in the organisation. Can be undone for 24 hours.", props: { job_id: ID, email: { type: "string", description: "The member's e-mail address.", maxLength: 254, pattern: "^[^@\\s]+@[^@\\s]+$" } }, required: ["job_id", "email"], edit: true, write: true, call: (a) => act("ASSIGN", a, { email: a.email }) },
  {
    name: "dpdp_draft_action", title: "Prepare a step for the person to confirm",
    description: "For anything with legal weight, and for marking a job not applicable. Nothing changes: give the person the confirmUrl; they sign in and decide. MARK_NA, DELETE and REMOVE_PERSON need a reason; ADD_PERSON and CHANGE_SIGNER an email; DRAFT a text.",
    props: {
      verb: { type: "string", description: "The step.", enum: DRAFT_VERBS },
      job_id: ID,
      reason: { type: "string", description: "Why.", maxLength: 1000 },
      email: { type: "string", description: "The person's e-mail address.", maxLength: 254 },
      text: { type: "string", description: "Draft wording.", maxLength: 3000 },
    },
    required: ["verb"], write: true,
    call: (a) => {
      const value: Record<string, unknown> = {}
      for (const k of ["reason", "email", "text"]) if (a[k] !== undefined) value[k] = a[k]
      return { path: "/drafts", body: { verb: a.verb, job_id: a.job_id ?? null, value } }
    },
  },
  {
    name: "dpdp_suggest", title: "Send a product suggestion",
    description: "Sends an idea about the product to the VERIDIAN team; other customers' assistants can see its title and text. Never include names or details of a person or organisation. Ask the person first.",
    props: {
      kind: { type: "string", description: "Sort of idea.", enum: ["feature", "improvement", "report", "fix", "wording", "other"] },
      title: { type: "string", description: "5 to 120 characters.", maxLength: 120 },
      body: { type: "string", description: "The idea, with no personal or organisation details.", maxLength: 2000 },
    },
    required: ["kind", "title", "body"], write: true,
    call: (a) => ({ path: "/suggestions", body: { kind: a.kind, title: a.title, body: a.body } }),
  },
]

/** What tools/list shows for one tool. */
export function describe(t: Tool) {
  return {
    name: t.name, title: t.title, description: t.description,
    inputSchema: { type: "object", properties: t.props, required: t.required ?? [], additionalProperties: false },
    annotations: { title: t.title, readOnlyHint: !t.write, destructiveHint: false, idempotentHint: !t.write, openWorldHint: false },
  }
}

/** Strict: unknown names, wrong types and out-of-range values are refused before anything is called. */
export function checkArgs(t: Tool, args: unknown): string | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return "Arguments must be an object."
  const a = args as Record<string, unknown>
  for (const k of t.required ?? []) if (a[k] === undefined || a[k] === "") return `Missing: ${k}.`
  for (const [k, v] of Object.entries(a)) {
    const p = Object.hasOwn(t.props, k) ? t.props[k] : undefined
    if (!p) return `Unknown argument: ${k}.`
    if (!(p.type === "integer" ? Number.isInteger(v) : typeof v === p.type)) return `${k} must be a ${p.type}.`
    if (p.enum && !p.enum.includes(v as string)) return `${k} must be one of: ${p.enum.join(", ")}.`
    if (typeof v === "string" && p.maxLength && v.length > p.maxLength) return `${k} is too long.`
    if (typeof v === "string" && p.pattern && !new RegExp(p.pattern).test(v)) return `${k} is not in the right form.`
    if (typeof v === "number" && ((p.minimum !== undefined && v < p.minimum) || (p.maximum !== undefined && v > p.maximum))) return `${k} is out of range.`
  }
  return null
}
