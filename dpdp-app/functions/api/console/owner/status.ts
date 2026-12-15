// Cloudflare Pages Function: GET /api/console/owner/status (P07 role-route skeleton, flag OFF). See console-owner-route.ts.
// Plain English: owner-only route. While the flag is off it answers 404 and reads nothing. The role lookup is not wired yet,
// so even with the flag on, every caller is refused (403). Nothing is stored or sent.
import { handleOwnerRoute } from "../../../../src/lib/console-owner-route"

export const onRequestGet = async (): Promise<Response> => {
  const r = await handleOwnerRoute({ session: null, roleOf: async () => null })
  return new Response(r.status === 404 ? null : JSON.stringify(r.body), {
    status: r.status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" },
  })
}
