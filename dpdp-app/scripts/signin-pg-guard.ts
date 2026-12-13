// Sign-in REAL-POSTGRES CHECK, the GUARD (P07). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINPGGUARD. Date: 2026-12-13.
// Plain English: the check script creates schemas and deletes rows, so it must never reach a hosted database. Different URL
// parsers disagree about where the host is (WHATWG ends the authority at "#"; the Postgres driver ends it only at "/" or "?"
// and takes the host after the LAST "@"). So the guard is a strict ALLOW-LIST on the whole string, not a parser. First every
// character must be printable ASCII (no spaces, no CR, no LF, no unicode look-alikes). Then the regex must match exactly.
// The password, if any, must not contain @ # / \ ? % (write a local test password without them).
// The regex groups: 1 = scheme, 2 = host, 3 = port (optional). The port must be 1 to 65535 (checked below the regex).
const PRINTABLE_ASCII_ONLY = /^[\x21-\x7e]+$/
const LOCAL_URL = /^postgres(ql)?:\/\/(?:[^@#/\\?%]+@)?(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?\/[A-Za-z0-9_]+$/

/** Throws unless the whole URL is printable ASCII and matches the allow-list (a local host, an optional port from 1 to 65535, a plain database name). Pure. */
export function assertLocalDatabaseUrl(raw: string | undefined): void {
  if (!raw) throw new Error("set DPDP_SIGNIN_TEST_DB_URL to a LOCAL throwaway database")
  if (!PRINTABLE_ASCII_ONLY.test(raw)) throw new Error("refused: DPDP_SIGNIN_TEST_DB_URL has a space, a control character or a non-ASCII character")
  const m = LOCAL_URL.exec(raw)
  if (!m) {
    throw new Error("refused: DPDP_SIGNIN_TEST_DB_URL must be postgres://[user[:password]@]localhost|127.0.0.1|[::1][:port]/dbname with no other characters")
  }
  if (m[3] !== undefined) {
    const port = Number(m[3])
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("refused: the port must be a number from 1 to 65535")
  }
}

/** After connecting: the server must answer on a loopback address, or on a Unix socket (no network address at all). */
export function isLoopbackServerAddr(addr: string | null | undefined): boolean {
  if (addr === null || addr === undefined || addr === "") return true // Unix socket: local by definition
  return addr === "127.0.0.1" || addr === "::1"
}
