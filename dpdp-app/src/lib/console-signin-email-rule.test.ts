// The owner rule (DEC-PORT-017): the word is "email". No company, work, business or corporate e-mail wording, and every
// address domain is accepted, including gmail. These tests pin the sign-in address check and the sign-in copy (audit: copy PR).
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { isPlausibleAddress } from "./console-signin-service"

describe("sign-in addresses: every free-mail domain is accepted (DEC-PORT-017)", () => {
  test("a gmail address is accepted", () => {
    expect(isPlausibleAddress("person.example@gmail.com")).toBe(true)
  })
  test("other free-mail domains are accepted too", () => {
    for (const a of ["person@yahoo.com", "person@outlook.com", "person@hotmail.com", "person@rediffmail.com"]) {
      expect(isPlausibleAddress(a)).toBe(true)
    }
  })
  test("a business-looking domain is accepted (no domain rule exists)", () => {
    expect(isPlausibleAddress("person@example.com")).toBe(true)
  })
})

describe("sign-in copy never says company, work, business or corporate e-mail (DEC-PORT-017)", () => {
  test("no console sign-in source file uses those phrases", () => {
    const banned = /\b(company|work|business|corporate|office)[ -]?e-?mail\b/i
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) && /console|signin|sign-in/i.test(name)) {
          if (banned.test(readFileSync(path, "utf8"))) offenders.push(path)
        }
      }
    }
    walk(join(import.meta.dir, ".."))
    expect(offenders).toEqual([])
  })
})
