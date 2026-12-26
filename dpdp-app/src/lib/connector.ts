// Project: DPDP  Date: 2026-12-26
// Purpose: the words and calls behind /app/connect/, kept out of the component so they can be tested without a browser.
import { createAiWorkLink, fetchMyClients, fetchMyPage, revokeAiLink } from "./api"
import type { DpdpClient } from "./client"

/** Shown in "Your AI links", so the person can find the connection and switch it off. */
export const CONNECTOR_LABEL = "Claude connector"

export const connectorUrl = (origin: string): string => `${origin}/mcp`
export const addToClaudeUrl = (origin: string): string =>
  `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: "add-custom-connector", connectorName: "VERIDIAN DPDP", connectorUrl: connectorUrl(origin) })}`

export const requestFromHash = (hash: string): string | null => /^#req=([A-Za-z0-9_-]{20,4096})$/.exec(hash)?.[1] ?? null

export type Org = { id: string; name: string }

/** The person's own organisation first, then (for a firm) the clients they look after. */
export async function myOrganisations(client: DpdpClient): Promise<Org[]> {
  const page = await fetchMyPage(client)
  const clients = await fetchMyClients(client).catch(() => [])
  const all: Org[] = [{ id: page.org.id, name: page.org.name }]
  for (const c of clients) if (!all.some((o) => o.id === c.org.id)) all.push({ id: c.org.id, name: c.org.name })
  return all
}

/** The address the person is signed in with, shown before they press Allow. */
export async function signedInEmail(client: DpdpClient): Promise<string | null> {
  const { data } = await client.auth.getSession()
  return data.session?.user?.email ?? null
}

export type Post = (body: Record<string, unknown>) => Promise<{ ok: boolean; data: { redirect?: string; returnsTo?: string; error_description?: string } }>

export const postApprove: Post = async (body) => {
  const res = await fetch("/oauth/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, data }
}

/**
 * Allow: make one AI work link (other people's e-mail addresses hidden, 30 days), hand its key to our own server, and get the
 * address to go back to. The key is never shown. If the server refuses, the link is switched off again.
 */
export async function allow(client: DpdpClient, req: string, orgId: string, smallEdits: boolean, post: Post = postApprove): Promise<string> {
  const link = await createAiWorkLink(client, { level: smallEdits ? 1 : 0, hideEmails: true, days: 30, label: CONNECTOR_LABEL, orgId })
  let out: Awaited<ReturnType<Post>> | null = null
  try {
    out = await post({ req, linkKey: link.token })
  } finally {
    if (!out?.ok || !out.data.redirect) await revokeAiLink(client, link.linkId).catch(() => {})
  }
  if (!out.ok || !out.data.redirect) throw new Error(out.data.error_description ?? "That did not work. Start again from Claude.")
  return out.data.redirect
}
