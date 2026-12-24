// Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-003   Date: 2026-12-24
// Purpose: decisions, own history, answer undo and the e-mail record (db/pending-migrations 0782 to 0786), and the Data map rows.
// Records only: nothing here deletes or moves any file or data.
import type { AnswerRow } from "./answers"
import { RpcFailure } from "./api"
import type { DpdpClient } from "./client"
import type { IcpItem } from "./icp"
import type { ErasureWire, EvidenceWire } from "./icp-prove"

export type DecisionAction = "delete" | "move_to_link"
export type Decision = { id: string; itemId: string; action: DecisionAction; link: string | null; decidedAt: string; canUndo: boolean }
export type EmailRecord = { id: string; membershipId: string; kind: string; periodKey: string | null; status: string; createdAt: string }
export type OwnHistoryRow = { id: string; summary: string; actorLabel: string; occurredAt: string }

async function call<T>(client: DpdpClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new RpcFailure(error)
  return data as T
}
export const fetchDecisions = (c: DpdpClient, orgId: string) => call<Decision[]>(c, "dpdp_decisions", { p_org_id: orgId })
export const recordDecision = (c: DpdpClient, orgId: string, itemId: string, action: DecisionAction, link?: string) =>
  call<{ ok: true; changed: boolean }>(c, "dpdp_decision_record", { p_org_id: orgId, p_item_id: itemId, p_action: action, p_link: link ?? null })
export const undoDecision = (c: DpdpClient, orgId: string, id: string) => call<{ ok: true }>(c, "dpdp_decision_undo", { p_org_id: orgId, p_decision_id: id })
export const canUndoAnswers = (c: DpdpClient, orgId: string) => call<boolean>(c, "dpdp_answers_can_undo", { p_org_id: orgId })
export const undoAnswers = (c: DpdpClient, orgId: string) => call<{ ok: true; undone: number }>(c, "dpdp_answers_undo", { p_org_id: orgId })
export const fetchMyHistory = (c: DpdpClient, orgId: string) => call<OwnHistoryRow[]>(c, "dpdp_my_history", { p_org_id: orgId })
export const fetchEmailLog = (c: DpdpClient, orgId: string) => call<EmailRecord[]>(c, "dpdp_email_log", { p_org_id: orgId })

export const isHttpsLink = (link: string): boolean => link.length <= 500 && /^https:\/\/[^\s/?#@]+([/?#][^\s@]*)?$/.test(link)
export const decisionText = (action: DecisionAction | null | undefined, link?: string | null): string =>
  action === "delete" ? "Delete" : action === "move_to_link" ? `Move to ${link ?? ""}` : "No decision yet"

export type DataMapRow = { id: string; what: string; who: string; where: string; done: string; decision: string }

/** One row per register line: what exists, who holds it, where, what was done, and what was decided. */
export function buildDataMap(items: IcpItem[], answers: AnswerRow[], evidence: EvidenceWire[], erasures: ErasureWire[]): DataMapRow[] {
  return items.map((i) => {
    const held = answers.filter((a) => a.itemId === i.id && a.holds)
    const who = [i.holderLabel, held.length ? `${held.length} said they hold it` : null].filter(Boolean).join(" · ")
    const where = [...new Set([i.whereHeld, ...held.map((a) => a.whereText)].filter(Boolean))].join(" · ")
    const done = [
      ...evidence.filter((e) => e.itemId === i.id).map((e) => `Record: ${e.title}`),
      ...erasures.filter((e) => e.itemId === i.id).map((e) => `Deletion ${e.state === "done" ? "done" : e.state === "open" ? "still open" : "not needed"}: ${e.scope}`),
    ].join(" · ")
    return { id: i.id, what: i.name, who: who || "Not said", where: where || "Not said", done: done || "Nothing recorded", decision: decisionText(i.disposition, i.dispositionLink) }
  })
}
