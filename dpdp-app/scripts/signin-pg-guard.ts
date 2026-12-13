// Sign-in REAL-POSTGRES CHECK, the GUARD (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPGGUARD. Date: 2026-12-13.
// Plain English: the check script creates schemas and deletes rows, so it must never reach a hosted database. The driver can
// take the host from a QUERY PARAMETER (for example ?host=...) instead of the URL's host, so the guard refuses any query
// parameter at all, and accepts only a local host name. After connecting, the script also checks the server address.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"])

/** Throws unless the URL is a plain local URL with no query parameters. Pure: no network. */
export function assertLocalDatabaseUrl(raw: string | undefined): void {
  if (!raw) throw new Error("set DPDP_SIGNIN_TEST_DB_URL to a LOCAL throwaway database")
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new Error("refused: DPDP_SIGNIN_TEST_DB_URL is not a valid URL")
  }
  // Any query parameter (host, hostaddr, port, options, sslmode and the rest) could move the real target: refuse all of them.
  if (u.search !== "" || raw.includes("?")) throw new Error("refused: the URL must have no query parameters")
  if (!LOCAL_HOSTS.has(u.hostname)) throw new Error("refused: this check runs only against a local database, never a hosted project")
  // A comma or a percent sign in the host part is how multi-host and socket tricks are written: refuse them too.
  if (/[,%]/.test(raw.slice(raw.indexOf("@") + 1))) throw new Error("refused: the host part of the URL must be a single local host")
}

/** After connecting: the server must answer on a loopback address, or on a Unix socket (no network address at all). */
export function isLoopbackServerAddr(addr: string | null | undefined): boolean {
  if (addr === null || addr === undefined || addr === "") return true // Unix socket: local by definition
  return addr === "127.0.0.1" || addr === "::1"
}
