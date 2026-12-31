// DP-19: good and bad rows from a pasted sheet.
import { expect, test } from "bun:test"
import { IMPORT_MAX, billedNote, parseClientSheet } from "./client-import"

test("a pasted sheet: heading skipped, good rows kept, bad rows explained", () => {
  const rows = parseClientSheet(
    ["\uFEFFClient\tOwner email\tOwner name", "Mehta Traders\towner@mehta.example\tAsha", "", "No Address\t", "\towner@x.example", "mehta traders\tother@mehta.example", "Old Client\ta@old.example"].join("\r\n"),
    ["Old Client"],
  )
  expect(rows.map((r) => [r.name, r.problem])).toEqual([
    ["Mehta Traders", null],
    ["No Address", "The owner’s email is missing or wrong"],
    ["", "No client name"],
    ["mehta traders", "Already in your list"],
    ["Old Client", "Already in your list"],
  ])
  expect(rows[0]).toMatchObject({ line: 2, ownerEmail: "owner@mehta.example", ownerName: "Asha" })
})

test("commas and quoted names", () => {
  expect(parseClientSheet('"Rao, Iyer & Co",a@b.example')[0]).toMatchObject({ name: "Rao, Iyer & Co", ownerEmail: "a@b.example", problem: null })
})

test("at most IMPORT_MAX good rows at a time", () => {
  const rows = parseClientSheet(Array.from({ length: IMPORT_MAX + 1 }, (_, i) => `C${i},a${i}@b.example`).join("\n"))
  expect(rows.filter((r) => !r.problem).length).toBe(IMPORT_MAX)
  expect(rows.at(-1)!.problem).toContain("at a time")
})

test("the firm is told that clients above the included number are billed to it, never to the client", () => {
  expect(billedNote(0, 5)).toContain("includes 20 clients")
  expect(billedNote(0, 5)).toContain("₹499 a year")
  expect(billedNote(0, 5)).toContain("your clients are never billed")
  expect(billedNote(0, 5)).not.toContain("above the 20.")
  expect(billedNote(18, 5)).toContain("your list has 23 clients, 3 above the 20.")
})
