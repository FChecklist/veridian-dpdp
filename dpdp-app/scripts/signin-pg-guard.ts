// Sign-in REAL-POSTGRES CHECK, the GUARD (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPGGUARD. Date: 2026-12-13.
// Plain English: the check script creates schemas and deletes rows, so it must never reach a hosted database. The driver can
// take the host from other places than the URL's host (a query parameter such as ?host=), and a URL can hide a second host
// behind a second "@". So the guard works on the raw text as well as the parsed URL, and refuses anything unusual. It runs
// BEFORE any connection is made; a refused URL never reaches the network, and the password is never printed.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"])
const SCHEME = /^postgres(ql)?:\/\//

/** Throws unless the URL is a plain local URL with one authority, no query, no fragment and no odd characters. Pure. */
export function assertLocalDatabaseUrl(raw: string | undefined): void {
  if (!raw) throw new Error("set DPDP_SIGNIN_TEST_DB_URL to a LOCAL throwaway database")
  if (!SCHEME.test(raw)) throw new Error("refused: the URL must start with postgres:// or postgresql://")
  // Anything that could move the real target, or hide a part of the URL, is refused before parsing.
  if (/[?#\\]/.test(raw)) throw new Error("refused: the URL must have no query, no fragment and no backslash")
  const rest = raw.replace(SCHEME, "")
  // The authority is everything up to the first "/". It may hold ONE "@" (the user and password split); a second "@" is refused.
  const authority = rest.split("/")[0]
  if ((authority.match(/@/g) ?? []).length > 1) throw new Error("refused: the URL authority has more than one @")
  const hostPart = authority.includes("@") ? authority.slice(authority.lastIndexOf("@") + 1) : authority
  // Commas (several hosts), percent signs (encoded host or socket tricks), and a trailing dot are refused in the host part.
  if (/[,%]/.test(hostPart) || hostPart.endsWith(".")) throw new Error("refused: the host part must be a single plain local host")
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new Error("refused: DPDP_SIGNIN_TEST_DB_URL is not a valid URL")
  }
  if (u.search !== "" || u.hash !== "") throw new Error("refused: the URL must have no query and no fragment")
  if (!LOCAL_HOSTS.has(u.hostname)) throw new Error("refused: this check runs only against a local database, never a hosted project")
}

/** After connecting: the server must answer on a loopback address, or on a Unix socket (no network address at all). */
export function isLoopbackServerAddr(addr: string | null | undefined): boolean {
  if (addr === null || addr === undefined || addr === "") return true // Unix socket: local by definition
  return addr === "127.0.0.1" || addr === "::1"
}
