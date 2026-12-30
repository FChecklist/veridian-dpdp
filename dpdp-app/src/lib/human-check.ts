// Project DPDP. Date 2026-12-30. Purpose: the optional human check (Cloudflare Turnstile) on every place this app asks Supabase to e-mail a sign-in link or code.
// It is on only when the build was given a site key (VITE_TURNSTILE_SITE_KEY). Without one nothing is loaded and each request is exactly what it was before.
// Order for the owner: the site with the key must be live FIRST, and only then the captcha setting in Supabase switched on.

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
export const HUMAN_CHECK_FAILED = "The human check did not finish. Please check your internet connection, then try again."
export const HUMAN_CHECK_WAIT_MS = 90_000 // long on purpose: a slow connection must not be taken for a failure

type Turnstile = {
  render(box: HTMLElement, opts: { sitekey: string; callback(token: string): void; "error-callback"(): void }): string
  remove(id: string): void
}
declare global { interface Window { turnstile?: Turnstile } }

let loading: Promise<void> | null = null
const loadScript = () => (loading ??= new Promise<void>((ok, no) => {
  if (window.turnstile) return ok()
  const s = document.createElement("script")
  s.src = SCRIPT
  s.async = true
  s.onload = () => ok()
  s.onerror = () => { loading = null; s.remove(); no(new Error(HUMAN_CHECK_FAILED)) }
  document.head.appendChild(s)
}))

/** One fresh token per request (a token is good once). Returns {} when the check is off, so it can be spread into the request options. */
export async function humanCheckOptions(siteKey: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || "", waitMs: number = HUMAN_CHECK_WAIT_MS): Promise<{ captchaToken?: string }> {
  if (!siteKey) return {}
  await loadScript()
  const captchaToken = await new Promise<string>((ok, no) => {
    const box = document.createElement("div")
    Object.assign(box.style, { position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "12px", zIndex: "2147483000" })
    document.body.appendChild(box)
    let id = ""
    let done = false
    const end = (token: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      setTimeout(() => { try { window.turnstile?.remove(id) } catch { /* already gone */ } box.remove() }, 300)
      if (token) ok(token)
      else no(new Error(HUMAN_CHECK_FAILED))
    }
    const timer = setTimeout(() => end(""), waitMs)
    try { id = window.turnstile!.render(box, { sitekey: siteKey, callback: end, "error-callback": () => end("") }) } catch { end("") }
  })
  return { captchaToken }
}
