// Step 11.4: the two boxes and the one saved line.
import { expect, test } from "bun:test"
import { DIAL_CODES, LINE_MAX, codeForCountry, joinPhone, openBoxes, shownCode, splitPhone, typeNumber } from "./phone"

test("country code pre-selection, with India when unknown", () => {
  expect(codeForCountry("AE")).toBe("971")
  expect(codeForCountry("XX")).toBe("91")
  expect(codeForCountry(null)).toBe("91")
})

test("saved numbers come back into the two boxes and join to the same line", () => {
  expect(splitPhone("+91 9876543210")).toEqual({ code: "91", number: "9876543210" })
  expect(splitPhone("+971501234567")).toEqual({ code: "971", number: "501234567" })
  expect(splitPhone("9876543210")).toEqual({ code: null, number: "9876543210" })
  expect(joinPhone("91", "9876543210")).toBe("+91 9876543210")
  expect(joinPhone("91", "+44 20 7946 0000")).toBe("+44 20 7946 0000")
  expect(joinPhone("91", "  ")).toBe("")
})

test("a pasted full number keeps every digit", () => {
  const pasted = "+91 98765 43210"
  expect(pasted.length).toBeLessThanOrEqual(LINE_MAX) // it fits what the database keeps
  expect(typeNumber(openBoxes(""), "91", pasted).line).toBe(pasted)
  // Spaces that would push the line past the database's 20 characters are dropped, not digits.
  expect(joinPhone("971", "50 123 45 67 89 01")).toBe("+971 5012345678901")
})

test("typing before the country answer arrives: the list and the saved line agree afterwards", () => {
  const typed = typeNumber(openBoxes(""), codeForCountry(null), "9876543210")
  expect(typed.line).toBe("+91 9876543210")
  expect(shownCode(typed.boxes, codeForCountry("US"))).toBe("91")
  // Nothing typed yet: the answer still moves the list.
  expect(shownCode(openBoxes(""), codeForCountry("US"))).toBe("1")
})

test("a number saved without a code, edited from abroad, gets no code until one is picked", () => {
  const boxes = openBoxes("9876543210")
  expect(shownCode(boxes, codeForCountry("AE"))).toBe("")
  expect(typeNumber(boxes, "971", "9876543211").line).toBe("9876543211")
  expect(joinPhone("91", "9876543210")).toBe("+91 9876543210") // once picked
})

test("the longest line from the longest code still fits", () => {
  const longest = Math.max(...DIAL_CODES.map(([, d]) => d.length))
  expect(joinPhone("9".repeat(longest), "1".repeat(14)).length).toBeLessThanOrEqual(LINE_MAX)
})

test("a typed code that is not in the list shows no code, and the number is saved as typed", () => {
  const typed = typeNumber(openBoxes(""), "91", "+355 69 123 4567")
  expect(shownCode(typed.boxes, "91")).toBe("")
  expect(typed.line).toBe("+355 69 123 4567")
  // Deleting it brings the chosen code back.
  expect(shownCode(typeNumber(typed.boxes, "91", "98765").boxes, "91")).toBe("91")
})
