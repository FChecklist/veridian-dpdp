// Project: DPDP  Date: 2026-12-26
// Purpose: the one place the connector talks to the existing AI link service. The link key goes in a header, never in the
// address, and is removed from whatever comes back.
import { UPSTREAM } from "../ai/_proxy"
import type { Deps } from "./common"

/** Fields that must never reach the assistant: price / payment notices, and the address that contains the link key. */
const DROP = ["notice", "billingNotice", "billing", "base"]

export type Upstream = { status: number; body: unknown }

export async function callLink(d: Deps, key: string, path: string, opts: { body?: unknown; caller?: Request; session?: string; setupCheck?: boolean } = {}): Promise<Upstream> {
  const headers: Record<string, string> = { accept: "application/json", "x-dpdp-link-key": key }
  const c = opts.caller
  // Our own check while the connection is being set up is not the assistant using the link: with no address and no tool name the
  // AI link service records no use, so the assistant's first call is the first use.
  headers["user-agent"] = opts.setupCheck ? "" : c?.headers.get("user-agent") || "veridian-dpdp-connector"
  const ip = c?.headers.get("cf-connecting-ip")
  if (ip) headers["x-dpdp-client-ip"] = ip
  const country = c?.headers.get("cf-ipcountry")
  if (country) headers["x-dpdp-client-country"] = country
  if (d.env.VISIT_PROXY_KEY) headers["x-dpdp-proxy-key"] = d.env.VISIT_PROXY_KEY
  // Recorded by the audit trail as the caller's own claim, so connector calls can be told apart and grouped.
  if (opts.session) headers["x-ai-session"] = opts.session
  if (opts.body !== undefined) headers["content-type"] = "application/json"
  const res = await d.fetch(`${UPSTREAM}/_${path}`, {
    method: opts.body === undefined ? "GET" : "POST",
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  })
  const text = (await res.text()).split(key).join("[link]")
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { status: res.ok ? 502 : res.status, body: { error: "The service did not answer as expected. Try again in a minute." } }
  }
  if (body && typeof body === "object" && !Array.isArray(body)) for (const k of DROP) delete (body as Record<string, unknown>)[k]
  return { status: res.status, body }
}
