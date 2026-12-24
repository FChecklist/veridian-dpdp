// DPDP-059: the two dashboards, rendered to static HTML (no browser needed).
import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { ClientDashboard } from "./ClientDashboard"
import { FirmDashboard } from "./FirmDashboard"
import type { CaClient } from "@/lib/api"
import type { ObligationRow } from "@/lib/dpdp-onepage/view-model"

const job: ObligationRow = { id: "1", part: 1, what: "w", dataSet: null, dataTypes: null, lawCodes: null, by: null, isGroup: false, due: new Date(Date.now() + 86_400_000), yes: false, na: false, dependsOnObligationId: null, sent: 0 }
const client: CaClient = { org: { id: "o", name: "Client", product: "firm" }, caSub: "partner", done: 0, total: 3, whereItIs: "x", dataLocations: 0, ownerConfirmedAt: null, setUpByMe: true }

describe("ClientDashboard", () => {
  test("an answered line shows and moves the job to Decide", () => {
    const before = renderToStaticMarkup(<ClientDashboard rows={[job]} />)
    const after = renderToStaticMarkup(<ClientDashboard rows={[job]} held={["Staff records"]} />)
    expect(before).not.toContain("Data items held")
    expect(after).toContain("Data items held")
    expect(before).toContain("Say what data there is")
    expect(after).toContain("Name who will do each job")
  })
})

describe("FirmDashboard", () => {
  test("a client with answers is counted and shows an age", () => {
    const before = renderToStaticMarkup(<FirmDashboard clients={[client]} />)
    const after = renderToStaticMarkup(<FirmDashboard clients={[{ ...client, answeredPeople: 1, pendingSince: new Date(Date.now() - 3 * 86_400_000).toISOString() }]} />)
    expect(before).not.toContain("Clients with answers")
    expect(after).toContain("Clients with answers")
    expect(after).toContain("3 days")
  })
})
