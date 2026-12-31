// Step 11.4: the two boxes and the one saved line.
import { expect, test } from "bun:test"
import { DIAL_CODES, NUMBER_MAX, codeForCountry, joinPhone, splitPhone } from "./phone"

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

test("the longest line still fits the database's 20 characters", () => {
  const longest = Math.max(...DIAL_CODES.map(([, d]) => d.length))
  expect(joinPhone("9".repeat(longest), "1".repeat(NUMBER_MAX)).length).toBeLessThanOrEqual(20)
})
