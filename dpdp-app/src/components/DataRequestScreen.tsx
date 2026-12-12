// Data-request screen (P07 builder work, steps 25-26). NOT mounted by any route. Behind CONSOLE_CONSENT_SCREENS_ENABLED (OFF).
// Renders what requestScreenModel says. Words are placeholders until the owner approves them (console-screens.ts).
import { placeholder, type ScreenModel } from "../lib/console-screens"

export function DataRequestScreen(props: { model: ScreenModel; onSubmit: () => void }) {
  const { model } = props
  if (!model.visible) return null
  return (
    <section aria-live="polite">
      <h2>{placeholder("request.title")}</h2>
      {model.message ? <p role={model.tone === "error" ? "alert" : "status"}>{model.message}</p> : null}
      {model.canSubmit ? <button type="button" onClick={props.onSubmit}>{placeholder("request.submit")}</button> : null}
    </section>
  )
}
