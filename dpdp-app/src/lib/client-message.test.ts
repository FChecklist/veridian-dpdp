// DP-02: both hand-sent messages carry the client name and the sign-in link.
import { expect, test } from "bun:test"
import { clientMessage, signInLink, weeklySummary, whatsappUrl } from "./client-message"

test("the message and the WhatsApp link name the client and the sign-in page", () => {
  const link = signInLink("https://dpdp.example.test/")
  expect(link).toBe("https://dpdp.example.test/app/")
  const message = clientMessage("Mehta & Sons", link)
  expect(message).toContain("Mehta & Sons")
  expect(message).toContain(link)
  expect(decodeURIComponent(whatsappUrl(message).split("?text=")[1])).toBe(message)
})

// DP-28: the weekly note carries counts only.
test("the weekly summary names the organisation and the counts, and no e-mail address", () => {
  const text = weeklySummary({ name: "Mehta Traders", done: 3, total: 10, signedOff: false }, "https://dpdp.example.test/app/")
  expect(text).toContain("Mehta Traders: 3 of 10 jobs done. 7 still to do.")
  expect(text).toContain("https://dpdp.example.test/app/")
  expect(text).not.toContain("@")
  expect(weeklySummary({ name: "A", done: 10, total: 10, signedOff: false }, "x")).toContain("sign-off is next")
  expect(weeklySummary({ name: "A", done: 10, total: 10, signedOff: true }, "x")).toContain("signed off")
})
