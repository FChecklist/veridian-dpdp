// Console sign-in STORE ADAPTER (P07 PR 3). Plain English: this is the piece that writes sign-in data to a
// database. It implements the SigninStore interface used by console-signin-service.ts, on top of an injected
// SQL client, so the service never sees SQL. The SQL below is written to the atomic rules the service needs:
//  - the rate limit is one transaction: take a per-address lock, count, insert only under the limit;
//  - single use is one conditional UPDATE that returns the row only to the caller that changed it;
//  - the token itself is never stored: only its hash.
// The tables it uses are created by db/console/0001 and 0002, APPLIED to verdian-ai on 13 Dec 2026 (DEC-P07-011). The
// retention prune (db/console/0003) is NOT applied. No code here applies a migration (applying one is an owner step).
import type { AuditEvent, LinkRecord, SigninStore } from "./console-signin-service"

export type SqlRow = Record<string, unknown>
/**
 * Requirements the injected client must meet (the rate limit depends on them):
 *  - tx() runs BEGIN on one dedicated connection, and nothing runs before the first statement in the callback;
 *  - every q.query inside the callback uses that same connection;
 *  - a throw inside the callback rolls back; there is no nesting inside an outer transaction;
 *  - a pooler in transaction mode is fine; an autocommit client is NOT (the advisory lock would release at once).
 */
export interface SqlClient {
  query(sql: string, params: unknown[]): Promise<SqlRow[]>
  tx<T>(fn: (q: SqlClient) => Promise<T>): Promise<T>
}
export type StoreLimits = {
  requestLimit: number
  requestWindowMs: number
  /** The injected clock (the same one the service uses). Never the system clock inside the adapter. */
  now: () => number
}

const num = (v: unknown) => Number(v)

export type ClaimOutcome = { ok: true } | { ok: false; reason: string }

// Counts the rows for one key at or after `since`. Anything but a finite count fails closed (throws).
async function countSince(q: SqlClient, key: string, since: number): Promise<number> {
  const rows = await q.query("SELECT count(*)::int AS n FROM console_signin_requests WHERE address_key = $1 AND at_ms >= $2", [key, since])
  const n = rows[0] ? num(rows[0].n) : Number.NaN
  if (!Number.isFinite(n)) throw new Error("unexpected count result")
  return n
}

export function createSigninStore(db: SqlClient, limits: StoreLimits): SigninStore {
  // Refuse unsafe settings at creation: a zero limit or a short history would silently switch the limits off.
  if (!Number.isInteger(limits.requestLimit) || limits.requestLimit < 1 || limits.requestLimit > 1000) throw new Error("requestLimit must be a whole number from 1 to 1000")
  if (!Number.isInteger(limits.requestWindowMs) || limits.requestWindowMs < 1) throw new Error("requestWindowMs must be a whole number of milliseconds, at least 1")
  if (typeof limits.now !== "function") throw new Error("now must be an injected clock")
  return {
    async claimRequestSlot(key: string, at: number): Promise<boolean> {
      // Plain English: one transaction. The lock makes two requests for the same address queue up, so the
      // count below is never stale. Only then do we insert, and only under the limit.
      return db.tx(async (q) => {
        // The isolation level is set first, explicitly: the lock-then-count order is only correct under READ COMMITTED.
        await q.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED", [])
        // Two-key lock: a fixed namespace plus the address key. A 32-bit hash collision would only make two
        // addresses wait for each other (slower), never give a wrong count. Known minor: see docs/KNOWN_ISSUES.md.
        await q.query("SELECT pg_advisory_xact_lock(hashtext('console_signin_rate'), hashtext($1))", [key])
        const rows = await q.query(
          "SELECT count(*)::int AS n FROM console_signin_requests WHERE address_key = $1 AND at_ms >= $2",
          [key, at - limits.requestWindowMs],
        )
        // Fail CLOSED: anything but a finite count from the database is an error, never a granted slot.
        const n = rows[0] ? num(rows[0].n) : Number.NaN
        if (!Number.isFinite(n)) throw new Error("unexpected count result")
        if (n >= limits.requestLimit) return false
        await q.query("INSERT INTO console_signin_requests (address_key, at_ms) VALUES ($1, $2)", [key, at])
        return true
      })
    },

    async listFailureTimes(key: string): Promise<number[]> {
      // No age cutoff in this read: the lock uses only the last 30 minutes, and rows older than 1 day are deleted by the
      // prune (db/console/0003, scheduled by the owner). See docs/KNOWN_ISSUES.md item 3.
      const rows = await db.query(
        "SELECT at_ms FROM console_signin_failures WHERE address_key = $1 ORDER BY at_ms",
        [key],
      )
      return rows.map((r) => num(r.at_ms))
    },

    async recordFailure(key: string, at: number): Promise<void> {
      await db.query("INSERT INTO console_signin_failures (address_key, at_ms) VALUES ($1, $2)", [key, at])
    },

    async insertLink(link: LinkRecord): Promise<void> {
      // Only the hash is stored. The token never reaches this function.
      await db.query(
        "INSERT INTO console_signin_links (id, address_key, exact_address, token_hash, issued_at_ms, used) VALUES ($1, $2, $3, $4, $5, $6)",
        [link.id, link.addressKey, link.exactAddress, link.tokenHash, link.issuedAt, link.used],
      )
    },

    async findLink(tokenHash: string): Promise<LinkRecord | null> {
      const rows = await db.query(
        "SELECT id, address_key, exact_address, token_hash, issued_at_ms, used FROM console_signin_links WHERE token_hash = $1",
        [tokenHash],
      )
      return rows[0] ? toLink(rows[0]) : null
    },

    async markUsedIfUnused(tokenHash: string, notBeforeMs?: number): Promise<LinkRecord | null> {
      // ONE conditional UPDATE: only the caller that flips used from false to true gets a row back.
      // When the caller passes notBeforeMs (the oldest issue time still inside the link lifetime), the SAME statement
      // also refuses an expired link, so use and expiry cannot be raced apart (audit A, P07 PR 3).
      const expiry = notBeforeMs === undefined ? "" : " AND issued_at_ms >= $2"
      const rows = await db.query(
        "UPDATE console_signin_links SET used = true WHERE token_hash = $1 AND used = false" + expiry + " RETURNING id, address_key, exact_address, token_hash, issued_at_ms, used",
        notBeforeMs === undefined ? [tokenHash] : [tokenHash, notBeforeMs],
      )
      return rows[0] ? toLink(rows[0]) : null
    },

    async claimKeySlot(key: string, atMs: number, limit: number, windowMs: number): Promise<ClaimOutcome> {
      // ONE key, ONE transaction: lock the key, drop this key's rows that are older than the window (the rows only
      // count inside the window, so this is safe), count, and insert only when there is room. A failed count throws.
      return db.tx(async (q) => {
        await q.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED", [])
        await q.query("SELECT pg_advisory_xact_lock(hashtext('console_signin_rate'), hashtext($1))", [key])
        // In-path delete (F-note, audit T): this key's rows older than the window are removed inside the same locked
        // transaction. The window is 15 minutes, so the rows removed here can no longer count for any decision. The daily
        // prune (db/console/0003) removes everything older than 1 day for keys that stop being used.
        await q.query("DELETE FROM console_signin_requests WHERE address_key = $1 AND at_ms < $2", [key, atMs - windowMs])
        const n = await countSince(q, key, atMs - windowMs)
        if (n >= limit) return { ok: false, reason: "rate_limited" }
        await q.query("INSERT INTO console_signin_requests (address_key, at_ms) VALUES ($1, $2)", [key, atMs])
        return { ok: true }
      })
    },

    async audit_event(e: AuditEvent): Promise<void> {
      // Kind, hashed actor and time only. No token, no raw address.
      await db.query("INSERT INTO console_audit_events (kind, actor, at_ms) VALUES ($1, $2, $3)", [e.kind, e.actor, e.at])
    },
  }
}

function toLink(r: SqlRow): LinkRecord {
  return {
    id: String(r.id),
    addressKey: String(r.address_key),
    exactAddress: String(r.exact_address),
    tokenHash: String(r.token_hash),
    issuedAt: num(r.issued_at_ms),
    used: r.used === true,
  }
}
