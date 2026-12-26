import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { BrandLine } from "./components/BrandLine"
import { ConnectPage } from "./components/ConnectPage"
import { createDpdpClient } from "./lib/client"

// /app/connect/: the assistant connector's setup page and its Allow screen.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrandLine />
    <ConnectPage client={createDpdpClient()} />
  </StrictMode>,
)
