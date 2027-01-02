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

test("on the yearly plan: clients above the included number are billed to the firm, never to the client", () => {
  const paid = (used: number) => ({ used, cap: null })
  expect(billedNote(paid(0), 5)).toContain("yearly plan includes 20 clients")
  expect(billedNote(paid(0), 5)).toContain("₹499 a year")
  expect(billedNote(paid(0), 5)).toContain("your clients are never billed")
  expect(billedNote(paid(0), 5)).not.toContain("above the 20.")
  expect(billedNote(paid(18), 5)).toContain("your firm has 23 clients, 3 above the 20.")
})

test("a trial firm is told the trial covers up to 10 clients, and nothing is counted above 20", () => {
  const note = billedNote({ used: 4, cap: 10 }, 30)
  expect(note).toContain("the free 30 days and the trial pack cover up to 10 clients")
  expect(note).toContain("you would have 34, so the ones above 10 will not be added")
  expect(note).not.toContain("above the 20.")
  expect(billedNote({ used: 4, cap: 10 }, 6)).not.toContain("will not be added")
})

test("account not read: both rules are stated and nothing is counted", () => {
  const note = billedNote(null, 50)
  expect(note).toContain("trial pack cover up to 10 clients")
  expect(note).toContain("yearly plan includes 20 clients")
  expect(note).not.toContain("With these")
})

test("a semicolon sheet with a comma in the client name is split on the semicolons", () => {
  const [row] = parseClientSheet("Mehta, Sons and Co;owner@client.example;Asha Mehta")
  expect([row.name, row.ownerEmail, row.problem]).toEqual(["Mehta, Sons and Co", "owner@client.example", null])
})

test("a comma sheet with two addresses in the e-mail cell is refused", () => {
  for (const line of ["Acme,a@x.example;b@y.example", "Acme,a@x.example;b@y.example,Asha"]) {
    const [row] = parseClientSheet(line)
    expect([row.name, row.problem]).toEqual(["Acme", "The owner’s email is missing or wrong"])
  }
})

test("an @ that is not an address does not turn a semicolon sheet into a comma sheet", () => {
  const [row] = parseClientSheet("Cafe @ Home, Ltd;owner@client.example")
  expect([row.name, row.ownerEmail, row.problem]).toEqual(["Cafe @ Home, Ltd", "owner@client.example", null])
})
