/// <reference types="bun-types" />
// The published grievance time is the owner's own wording (2026-10-05): "we reply within 14 days; we resolve issues through mutual discussion within
// 90 days". It must appear on the Privacy Notice exactly, and the earlier invented 7 / 30 day figures must not.
//
// 2026-12-23, project P07, DPDP-100 step DPDP-014: this file now also checks that the app's 30-day INTERNAL target and the 90-day LEGAL date stay apart,
// and that the 30 days never leaks into the words we publish. The database half of the same step is db/tests/0765_0769_assertions.sql (it runs the
// 0769 trigger on real Postgres 16 and shows officer_due_at unchanged). Nothing in THIS file runs SQL: the database checks below read text only.
// No names, e-mail addresses or phone numbers are copied into this file; the published pages hold a real officer's details, so the scans below only
// look for time words and never print a matching line.
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import type { IcpMockHost } from "./icp-mock"
import { icpRpc } from "./icp-mock"
import { renderClientPage } from "./client-page"
import { GRIEVANCE_OFFICER_TARGET_DAYS, grievanceOfficerDueOn } from "./icp-prove"

const APP = join(import.meta.dir, "..", "..")
const REPO = join(APP, "..")
const privacy = readFileSync(join(APP, "public", "privacy", "index.html"), "utf8")

describe("grievance response time", () => {
  test("the Privacy Notice says 14 days to reply and 90 days to resolve through mutual discussion", () => {
    expect(privacy).toContain("We reply within 14 days. We resolve issues through mutual discussion within 90 days.")
  })
  test("no other promised grievance time contradicts it", () => {
    expect(privacy).not.toContain("We reply within 7 days")
    expect(privacy).not.toContain("resolve within 30 days")
    expect(privacy).not.toContain("SPDI Rules' one-month period")
  })
})

// ---- helpers for the scans (DPDP-014) ----

/** Every file under a folder whose name ends with one of the endings. Skips node_modules and test files. */
function filesUnder(dir: string, endings: string[]): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...filesUnder(full, endings))
    else if (endings.some((e) => name.endsWith(e)) && !/\.test\./.test(name)) out.push(full)
  }
  return out
}
const rel = (p: string) => p.slice(APP.length + 1)
/** The text of a published page, one line per line, with the HTML tags taken out. */
const plainLines = (path: string) => readFileSync(path, "utf8").split("\n").map((l) => l.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
/** A line that talks about a grievance, a complaint or the officer, or promises a reply or a resolution. */
const GRIEVANCE_WORDS = /grievance|complain|officer|we reply|we resolve|resolve (it|issues)|reply within/i
const THIRTY = /\b30[ -]days?\b|\bthirty days\b/i

describe("DPDP-014: the 30-day internal target and the 90-day legal date stay apart (app function)", () => {
  test("the app's target is 30 days and it is a different number from the published 90", () => {
    expect(GRIEVANCE_OFFICER_TARGET_DAYS).toBe(30)
    expect(GRIEVANCE_OFFICER_TARGET_DAYS).toBeLessThan(90)
  })

  test("the helper counts 30 whole days across month ends, a year end and a leap day", () => {
    expect(grievanceOfficerDueOn("2026-01-01")).toBe("2026-01-31")
    expect(grievanceOfficerDueOn("2026-12-15")).toBe("2027-01-14")
    expect(grievanceOfficerDueOn("2028-02-01")).toBe("2028-03-02") // 2028 is a leap year
    expect(grievanceOfficerDueOn("2027-02-01")).toBe("2027-03-03")
  })

  test("a date the caller gives may be earlier than 30 days, never later", () => {
    expect(grievanceOfficerDueOn("2026-11-10", "2026-11-20")).toBe("2026-11-20")
    expect(grievanceOfficerDueOn("2026-11-10", "2026-12-10")).toBe("2026-12-10") // exactly 30 days: allowed
    expect(() => grievanceOfficerDueOn("2026-11-10", "2026-12-11")).toThrow(RangeError) // 31 days: refused
  })

  test("the offline server returns the 30-day target next to the 90-day date, and the 90-day date does not move", () => {
    const h: IcpMockHost = { product: "institution", rows: [], eventsThisWeek: 0, log: () => {} }
    const now = new Date("2026-11-11T10:00:00Z")
    const day = 86_400_000
    for (const receivedOn of ["2026-11-10", "2026-01-31", "2026-11-11"]) {
      const r = icpRpc(h, "dpdp_icp_request_log", { p: { type: "grievance", receivedOn, summary: "Fee receipt not received" } }, true, now)!
      expect(r.error).toBeNull()
      const got = r.data as { dueOn: string; officerDueOn: string }
      const at = Date.parse(`${receivedOn}T00:00:00Z`)
      expect(got.officerDueOn).toBe(new Date(at + 30 * day).toISOString().slice(0, 10))
      expect(got.dueOn).toBe(new Date(at + 90 * day).toISOString().slice(0, 10)) // the legal date is arrival + 90 days, whatever the target is
      expect(Date.parse(got.officerDueOn)).toBeLessThan(Date.parse(got.dueOn))
    }
  })

  test("a request that is not a grievance has no officer target and keeps its 90-day date", () => {
    const h: IcpMockHost = { product: "institution", rows: [], eventsThisWeek: 0, log: () => {} }
    const r = icpRpc(h, "dpdp_icp_request_log", { p: { type: "access", receivedOn: "2026-11-10" } }, true, new Date("2026-11-11T10:00:00Z"))!
    expect(r.error).toBeNull()
    const got = r.data as { dueOn: string; officerDueOn?: string }
    expect(got.officerDueOn).toBeUndefined()
    expect(got.dueOn).toBe("2027-02-08")
  })
})

describe("DPDP-014: the 0769 trigger and the app function agree (text checks; the database run is db/tests/0765_0769_assertions.sql)", () => {
  const sqlOf = (name: string) =>
    readFileSync(join(REPO, "db", "pending-migrations", name), "utf8")
      .split("\n")
      .filter((l) => !l.trim().startsWith("--")) // code only, so the header words do not count
      .join("\n")
  const trigger = sqlOf("0769_dpdp_grievance_officer_target_30_days.sql")

  test("the trigger adds the same number of days as the app constant", () => {
    const m = trigger.match(/received_at \+ interval '(\d+) days'/)
    expect(m).not.toBeNull()
    expect(Number(m![1])).toBe(GRIEVANCE_OFFICER_TARGET_DAYS)
  })

  test("the trigger never writes officer_due_at (the 90-day statutory date)", () => {
    expect(trigger).not.toMatch(/officer_due_at\s*:?=/)
    expect(trigger).not.toMatch(/set\s+officer_due_at/i)
    expect(trigger).not.toMatch(/new\.officer_due_at/)
  })

  test("the database assertion file exists and checks officer_due_at is unchanged (this is only a pointer: the proof is the CI database run)", () => {
    const f = join(REPO, "db", "tests", "0765_0769_assertions.sql")
    expect(existsSync(f)).toBe(true)
    const sql = readFileSync(f, "utf8")
    expect(sql).toContain("officer_due_at")
    expect(sql).toMatch(/90-day statutory date changed/)
  })
})

describe("DPDP-014: the published words keep 14 days to reply and 90 days to resolve, and never show the internal 30-day target", () => {
  const published = filesUnder(join(APP, "public"), [".html", ".txt", ".md"])

  test("there are published pages to scan, and the scan can see the Privacy Notice", () => {
    expect(published.length).toBeGreaterThan(5)
    expect(published.map(rel)).toContain(join("public", "privacy", "index.html"))
  })

  test("no published line that talks about a grievance, a complaint, the officer, a reply or a resolution says 30 days", () => {
    const bad: string[] = []
    for (const f of published) {
      plainLines(f).forEach((line, i) => {
        if (GRIEVANCE_WORDS.test(line) && THIRTY.test(line)) bad.push(`${rel(f)}:${i + 1}`) // file and line only: the line itself is never printed
      })
    }
    expect(bad).toEqual([])
  })

  test("every '30 days' left in the Privacy Notice is about keeping or deleting data, not about answering a person", () => {
    const lines = plainLines(join(APP, "public", "privacy", "index.html")).filter((l) => THIRTY.test(l))
    expect(lines.length).toBeGreaterThan(0) // the retention lines are there, so this check is not vacuous
    for (const l of lines) {
      expect(l).toMatch(/delet|export|expire|retain|keep|account/i)
      expect(l).not.toMatch(/we reply|we resolve|grievance|complain/i)
    }
  })

  test("the Privacy Notice states the reply time once, with the 14 and the 90 in the same sentence pair", () => {
    const count = privacy.split("We reply within 14 days.").length - 1
    expect(count).toBe(1)
    expect(privacy.split("within 90 days").length - 1).toBeGreaterThanOrEqual(1)
  })

  test("no published page promises a reply time other than 14 days", () => {
    const bad: string[] = []
    for (const f of published) {
      plainLines(f).forEach((line, i) => {
        for (const m of line.matchAll(/we reply within (\d+) days/gi)) if (m[1] !== "14") bad.push(`${rel(f)}:${i + 1}`)
      })
    }
    expect(bad).toEqual([])
  })

  // FINDING F-6 (written up in the PR, not fixed here): src/components/MyData.tsx tells a person who sent an access, correction or erasure request
  // "We reply within 30 days", while the Privacy Notice (section 7) promises 14. This test states the rule we want. It is marked "failing" so the suite
  // stays green while the defect is open; when the screen is fixed this test will start to pass, bun will report that, and the "failing" mark must go.
  test.failing("the screens in the app promise 14 days to reply, as the notice does (FINDING F-6: MyData.tsx says 30)", () => {
    const bad: string[] = []
    for (const f of filesUnder(join(APP, "src"), [".ts", ".tsx"])) {
      readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        for (const m of line.matchAll(/we reply within (\d+) days/gi)) if (m[1] !== "14") bad.push(`${rel(f)}:${i + 1}`)
      })
    }
    expect(bad).toEqual([])
  })
})

// DPDP-044: the client page (/o/<slug>) keeps the same two times and no 30-day target.
describe("grievance wording on the client page", () => {
  const promise = "We reply within 14 days. We resolve issues through mutual discussion within 90 days."
  const page = renderClientPage({ name: "Fixture", policy: null, officer: { name: "Fixture Officer", email: "officer@fixture.test", designation: null } })
  const keepsThePromise = (html: string) => html.includes(promise) && !/\b30[ -]days?\b|\bthirty days\b|one month/i.test(html)
  test("says 14 days and 90 days, with no 30-day target", () => {
    expect(keepsThePromise(page)).toBe(true)
  })
  test("negative check: the same rule fails without the 90-day sentence, or with a 30-day one", () => {
    expect(keepsThePromise(page.replace(" We resolve issues through mutual discussion within 90 days.", ""))).toBe(false)
    expect(keepsThePromise(page + "We resolve within 30 days.")).toBe(false)
  })
})
