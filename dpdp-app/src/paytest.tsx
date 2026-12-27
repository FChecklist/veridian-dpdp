// Project DPDP, v0.6.1, CHG-DPDP-20261227-001, 27 Dec 2026. Entry of the temporary /paytest/ page (owner's ₹1 / US$ 1 payment test).
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { PaymentTest } from "./components/PaymentTest"
import { createDpdpClient } from "./lib/client"

const client = createDpdpClient()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PaymentTest accessToken={() => client.accessToken()} />
  </StrictMode>,
)
