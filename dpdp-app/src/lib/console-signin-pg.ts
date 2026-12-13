// Console sign-in SQL CLIENT over postgres.js (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release).
// Change ID: CHG-P07-20261213-SIGNINPG. Date: 2026-12-13.
// Plain English: turns a postgres.js connection into the SqlClient the store needs. The store uses a real transaction with
// advisory locks and parameters. The driver instance is injected by the caller, so this file adds no dependency.
// Connection mode: the advisory transaction locks work in transaction mode too. The connection is still chosen in SESSION
// mode (port 5432) because the store's SQL statements are plain statements with a dedicated transaction per call; a
// transaction-mode pooler is only acceptable once the store is tested against it. The URL is an env secret
// (DPDP_SIGNIN_DB_URL), read by name and never logged here.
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
