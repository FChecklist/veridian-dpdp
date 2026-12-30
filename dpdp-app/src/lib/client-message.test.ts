// DP-02: both hand-sent messages carry the client name and the sign-in link.
import { expect, test } from "bun:test"
import { clientMessage, signInLink, whatsappUrl } from "./client-message"

test("the message and the WhatsApp link name the client and the sign-in page", () => {
  const link = signInLink("https://dpdp.example.test/")
  expect(link).toBe("https://dpdp.example.test/app/")
  const message = clientMessage("Mehta & Sons", link)
  expect(message).toContain("Mehta & Sons")
  expect(message).toContain(link)
  expect(decodeURIComponent(whatsappUrl(message).split("?text=")[1])).toBe(message)
})
