// Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-002   Date: 2026-12-24
// Purpose: per-person register answers (db/pending-migrations 0779) and the e-mail answer link (0780). No function takes a
// member id: a person can only answer for themselves.
import { RpcFailure } from "./api"
import type { DpdpClient } from "./client"

export type AnswerItem = { id: string; name: string; holds: boolean | null; whereText: string | null }
export type AnswerInput = { itemId: string; holds: boolean; where?: string }
export type AnswerRow = { itemId: string; name: string; membershipId: string; holds: boolean; whereText: string | null }
export type AnswerLinkPreview = { ok: true; orgName: string; items: AnswerItem[] } | { ok: false; reason: string }
export type AnswerLinkResult = { ok: true; saved: number } | { ok: false; reason: string }

async function call<T>(client: DpdpClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new RpcFailure(error)
  return data as T
}
export const fetchMyAnswers = (c: DpdpClient, orgId: string) => call<AnswerItem[]>(c, "dpdp_answers_mine", { p_org_id: orgId })
export const submitMyAnswers = (c: DpdpClient, orgId: string, answers: AnswerInput[]) => call<{ ok: true; saved: number }>(c, "dpdp_answers_submit", { p_org_id: orgId, p_answers: answers })
export const fetchAllAnswers = (c: DpdpClient, orgId: string) => call<AnswerRow[]>(c, "dpdp_answers_all", { p_org_id: orgId })
export const previewAnswerLink = (c: DpdpClient, token: string) => call<AnswerLinkPreview>(c, "dpdp_preview_answer_link", { p_token: token })
export const applyAnswerLink = (c: DpdpClient, token: string, answers: AnswerInput[]) => call<AnswerLinkResult>(c, "dpdp_apply_answer_link", { p_token: token, p_answers: answers })

/** The names of the lines at least one person says they hold. */
export function heldNames(rows: AnswerRow[]): string[] {
  return [...new Set(rows.filter((r) => r.holds).map((r) => r.name))]
}
