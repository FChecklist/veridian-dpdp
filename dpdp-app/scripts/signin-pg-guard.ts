// Sign-in REAL-POSTGRES CHECK, the GUARD (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPGGUARD. Date: 2026-12-13.
// Plain English: the check script creates schemas and deletes rows, so it must never reach a hosted database. Different URL
// parsers disagree about where the host is (WHATWG ends the authority at "#"; the Postgres driver ends it only at "/" or "?"
// and takes the host after the LAST "@"). So the guard is a strict ALLOW-LIST regex on the whole string, not a parser. Anything
// that does not match exactly is refused before any connection. The password, if any, must be a plain string with none of
// @ # / \ ? % or spaces (write a local test password without them).
const LOCAL_URL = /^postgres(ql)?:\/\/(?:[^@#\/\\?%\s]+@)?(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?\/[A-Za-z0-9_]+$/

/** Throws unless the whole URL matches the allow-list (a local host, an optional plain port, a plain database name). Pure. */
export function assertLocalDatabaseUrl(raw: string | undefined): void {
  if (!raw) throw new Error("set DPDP_SIGNIN_TEST_DB_URL to a LOCAL throwaway database")
  if (!LOCAL_URL.test(raw)) {
    throw new Error("refused: DPDP_SIGNIN_TEST_DB_URL must be postgres://[user[:password]@]localhost|127.0.0.1|[::1][:port]/dbname with no other characters")
  }
}

/** After connecting: the server must answer on a loopback address, or on a Unix socket (no network address at all). */
export function isLoopbackServerAddr(addr: string | null | undefined): boolean {
  if (addr === null || addr === undefined || addr === "") return true // Unix socket: local by definition
  return addr === "127.0.0.1" || addr === "::1"
}
