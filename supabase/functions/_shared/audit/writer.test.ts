// Project: DPDP. 28 Dec 2026. Purpose: failed audit writes are counted by a short code, and a failed key-ring build is not remembered.
import { describe, expect, test } from "bun:test"
import { cachedKeyRing, generateKeyB64, keyRingFrom } from "./seal.ts"
import { type Rpc, makeWriter } from "./writer.ts"

const key = generateKeyB64()
const get = (n: string) => (n === "DPDP_AUDIT_SEAL_KEY" ? key : undefined)
const input = { orgId: "o1", eventType: "staff_read" as const, actorType: "human" as const }

function fake(append: () => { data: unknown; error: { code?: string; message: string } | null }, noteThrows = false) {
  const notes: unknown[] = []
  const rpc: Rpc = async (fn, args) => {
    if (fn === "dpdp_audit_note_failure") {
      if (noteThrows) throw new Error("down")
      notes.push(args)
      return { data: null, error: null }
    }
    return append()
  }
  return { rpc, notes }
}
const note = (p_error: string) => ({ p_source: "edge_function", p_error })
const ok = () => ({ data: { id: "a", seq: 1, rowHash: "h" }, error: null })

describe("makeWriter failure notes", () => {
  test("a successful write notes nothing", async () => {
    const f = fake(ok)
    expect((await makeWriter(f.rpc, () => keyRingFrom(get)).append(input)).ok).toBe(true)
    expect(f.notes).toEqual([])
  })

  test("a missing key is noted as no_key", async () => {
    const f = fake(ok)
    const w = makeWriter(f.rpc, () => keyRingFrom(() => undefined))
    expect(await w.append(input)).toEqual({ ok: false, error: "no_key" })
    expect(f.notes).toEqual([note("no_key")])
    expect(w.stats.failed).toBe(1)
  })

  test("a database error is noted by its code, never its message", async () => {
    const f = fake(() => ({ data: null, error: { code: "23505", message: "some detail" } }))
    expect(await makeWriter(f.rpc, () => keyRingFrom(get)).append(input)).toEqual({ ok: false, error: "23505" })
    expect(f.notes).toEqual([note("23505")])
  })

  test("a thrown call is noted as rpc_failed", async () => {
    const f = fake(() => { throw new Error("network") })
    expect(await makeWriter(f.rpc, () => keyRingFrom(get)).append(input)).toEqual({ ok: false, error: "rpc_failed" })
    expect(f.notes).toEqual([note("rpc_failed")])
  })

  test("a note that cannot be written does not change the result", async () => {
    const f = fake(() => ({ data: null, error: { message: "x" } }), true)
    expect(await makeWriter(f.rpc, () => keyRingFrom(get)).append(input)).toEqual({ ok: false, error: "db_error" })
  })
})

describe("cachedKeyRing", () => {
  test("builds once and reuses", async () => {
    const ring = cachedKeyRing(get)
    expect(await ring()).toBe(await ring())
  })

  test("tries again after a failed build", async () => {
    let value: string | undefined
    const ring = cachedKeyRing((n) => (n === "DPDP_AUDIT_SEAL_KEY" ? value : undefined))
    await expect(ring()).rejects.toThrow()
    value = key
    expect((await ring()).current.id).toBe("k1")
  })
})
