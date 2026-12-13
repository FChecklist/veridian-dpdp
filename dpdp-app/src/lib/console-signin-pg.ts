// Console sign-in SQL CLIENT over postgres.js (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINPG. Date: 2026-12-13.
// Plain English: turns a postgres.js connection into the SqlClient the store needs. The store needs a real transaction
// (for the lock and the count) and parameters, so the connection must be a SESSION-mode connection (port 5432), not the
// transaction pooler. The driver instance is injected by the caller: this file imports nothing, so it adds no dependency.
// The connection string is an env secret (DPDP_SIGNIN_DB_URL) read by name only; it is never logged here.
import type { SqlClient, SqlRow } from "./console-signin-store"

/** The part of a postgres.js instance this adapter uses: raw parameterised SQL, and a transaction on one connection. */
export type PgLike = {
  unsafe: (text: string, params?: unknown[]) => PromiseLike<ReadonlyArray<Record<string, unknown>>>
  begin: <T>(fn: (tx: PgLike) => Promise<T>) => Promise<T>
}

export function sqlClientFromPg(pg: PgLike): SqlClient {
  const wrap = (conn: PgLike): SqlClient => ({
    async query(sql: string, params: unknown[]): Promise<SqlRow[]> {
      const rows = await conn.unsafe(sql, params)
      return [...rows]
    },
    tx<T>(fn: (q: SqlClient) => Promise<T>): Promise<T> {
      // One transaction on one connection: every query inside fn goes through the same tx handle.
      return conn.begin((tx) => fn(wrap(tx)))
    },
  })
  return wrap(pg)
}
