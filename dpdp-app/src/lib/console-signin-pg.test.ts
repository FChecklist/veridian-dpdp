// postgres.js adapter (P07 live wiring). Tests first. A fake postgres.js instance records the SQL and the parameters.
import { describe, expect, test } from "bun:test"
import { sqlClientFromPg, type PgLike } from "./console-signin-pg"

function fakePg(rows: Array<Record<string, unknown>>[] = []) {
  const log: string[] = []
  const queue = [...rows]
  const make = (name: string): PgLike => ({
    unsafe: async (text, params) => {
      log.push(`${name}:${text}:${JSON.stringify(params ?? [])}`)
      return queue.shift() ?? []
    },
    begin: async (fn) => {
      log.push(`${name}:begin`)
      const out = await fn(make(`${name}/tx`))
      log.push(`${name}:commit`)
      return out
    },
  })
  return { pg: make("root"), log }
}

describe("sqlClientFromPg", () => {
  test("query runs raw SQL with its parameters through the instance", async () => {
    const { pg, log } = fakePg([[{ n: 1 }]])
    const q = sqlClientFromPg(pg)
    expect(await q.query("SELECT $1::int AS n", [1])).toEqual([{ n: 1 }])
    expect(log).toEqual([`root:SELECT $1::int AS n:[1]`])
  })
  test("tx runs the callback on ONE transaction handle (begin, the queries, commit)", async () => {
    const { pg, log } = fakePg([[], []])
    const q = sqlClientFromPg(pg)
    await q.tx(async (inner) => {
      await inner.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED", [])
      await inner.query("SELECT 1", [])
      return 1
    })
    expect(log).toEqual([
      "root:begin",
      "root/tx:SET TRANSACTION ISOLATION LEVEL READ COMMITTED:[]",
      "root/tx:SELECT 1:[]",
      "root:commit",
    ])
  })
  test("a throw inside tx propagates (the driver rolls back)", async () => {
    const { pg } = fakePg()
    const q = sqlClientFromPg(pg)
    await expect(q.tx(async () => { throw new Error("boom") })).rejects.toThrow("boom")
  })
})
