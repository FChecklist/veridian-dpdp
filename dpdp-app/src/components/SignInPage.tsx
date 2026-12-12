// Console sign-in page (P07 PR 1). NOT mounted by any route. Behind CONSOLE_SIGNIN_ENABLED (OFF).
// It renders what signInPageModel says and nothing else. It makes no request by itself.
import { SUBMIT_LABEL, type PageModel } from "../lib/console-signin-page"

export function SignInPage(props: { model: PageModel; onSubmit: () => void }) {
  const { model } = props
  if (!model.visible) return null
  return (
    <section aria-live="polite">
      {model.message ? <p role={model.tone === "error" ? "alert" : "status"}>{model.message}</p> : null}
      {model.canSubmit ? <button type="button" onClick={props.onSubmit}>{SUBMIT_LABEL}</button> : null}
    </section>
  )
}
