// D3 (audit of PR 117): what one person typed is not shown to the next person who signs in in the same tab.
import { expect, test } from "bun:test"
import { keptBelongsTo, readKept, writeKept } from "./kept-state"

test("a different person signing in drops what was typed; the same person keeps it", () => {
  const store: Record<string, string> = {}
  const fake = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v; Object.defineProperty(fake, k, { value: v, enumerable: true, configurable: true, writable: true }) },
    removeItem: (k: string) => { delete store[k]; delete (fake as Record<string, unknown>)[k] },
  }
  const before = (globalThis as { window?: unknown }).window
  ;(globalThis as { window?: unknown }).window = { sessionStorage: fake }
  try {
    keptBelongsTo("first@fixture.test")
    writeKept("client-name", "Mehta Traders")
    keptBelongsTo("FIRST@fixture.test")
    expect(readKept("client-name", "")).toBe("Mehta Traders")
    keptBelongsTo("second@fixture.test")
    expect(readKept("client-name", "")).toBe("")
  } finally {
    ;(globalThis as { window?: unknown }).window = before
  }
})
