/// <reference types="bun-types" />
// Project P07 (DPDP). DPDP-100 step DPDP-008, 2026-12-23.
// Why this file exists: db/reference-migrations-icp-from-compliance-tracker/ holds exact copies of compliance-tracker files (0761 to 0763, their down
// files and icp-block.ts). The copies are only worth anything if they stay byte for byte the same as the source, so this test works out each file's
// Git blob fingerprint and compares it with the one recorded from compliance-tracker main (commit 800fc7c). It runs no SQL and needs no network.
import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const FOLDER = join(import.meta.dir, "..", "..", "..", "db", "reference-migrations-icp-from-compliance-tracker")

/** The blob recorded from FChecklist/compliance-tracker main, commit 800fc7c11ffb9a4fdbe6bbfa76256d23e6539d4b. Same as the table in the folder's README. */
const EXPECTED: Record<string, string> = {
  "0761_dpdp_icp_identify_classify.sql": "0dca37292600ce23b2bd5e001a8a01cd4c3493be",
  "0762_dpdp_icp_prove.sql": "f5911d5fb0a8afc0067f50d060bfe44ebfe4f195",
  "0763_dpdp_icp_monday_block.sql": "74bb70b2e2588e919cd3cef0ec7de49a733b3811",
  "down/0761_dpdp_icp_identify_classify.down.sql": "90c4c4434d659f0973d0192ef8a39b4757a7e81e",
  "down/0762_dpdp_icp_prove.down.sql": "96d2ff8e436d1ee6466ec6ce7a3826cf625c65bf",
  "down/0763_dpdp_icp_monday_block.down.sql": "da619142b93ec81151487a8e30e34b14d932f37e",
  "icp-block.ts": "e308b4b0b5e24e5378d85c8e8f48994791945bb5",
}

/** Git's own blob fingerprint: sha1 of "blob <byte length>\0" followed by the bytes. */
function gitBlob(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")
}

describe("DPDP-008: the ICP reference copies are byte for byte the compliance-tracker files", () => {
  for (const [name, blob] of Object.entries(EXPECTED)) {
    test(`${name} has the same Git blob as compliance-tracker main`, () => {
      const path = join(FOLDER, name)
      expect(existsSync(path)).toBe(true)
      expect(gitBlob(readFileSync(path))).toBe(blob)
    })
  }

  test("the folder holds exactly these seven files plus the README, nothing else", () => {
    const found: string[] = []
    for (const e of readdirSync(FOLDER, { withFileTypes: true })) {
      if (e.isDirectory()) for (const f of readdirSync(join(FOLDER, e.name))) found.push(`${e.name}/${f}`)
      else found.push(e.name)
    }
    expect(found.sort()).toEqual([...Object.keys(EXPECTED), "README.md"].sort())
  })

  test("the README lists every blob that this test checks", () => {
    const readme = readFileSync(join(FOLDER, "README.md"), "utf8")
    for (const blob of Object.values(EXPECTED)) expect(readme).toContain(blob)
  })

  test("the copies hold no e-mail address or phone number", () => {
    for (const name of Object.keys(EXPECTED)) {
      const text = readFileSync(join(FOLDER, name), "utf8")
      expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/)
      expect(text).not.toMatch(/\+91[ -]?\d{5}[ -]?\d{5}/)
    }
  })
})
