// What to do with the answer to an invite code. Project DPDP, 31 Dec 2026.
// The server's refusals are sentences written for the person, so they are shown as they are. Anything else (no network,
// a database without the function) is not an answer about the code: the code is kept and tried again on a later load.
import { RpcFailure } from "./api"

/** Database codes that mean "this code was judged and refused": not valid, former owner, too many waiting. */
const REFUSALS = ["22023", "42501", "53400"]

export function joinRefusal(e: unknown): string | null {
  return e instanceof RpcFailure && !!e.code && REFUSALS.includes(e.code) ? e.message : null
}
