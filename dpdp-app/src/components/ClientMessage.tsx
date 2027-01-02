// Project DPDP, DP-02 (30 Dec 2026): no invitation e-mail has gone, so the firm is told to send the link itself.
import { useState } from "react"
import { clientMessage, signInLink, weeklySummary, whatsappUrl } from "@/lib/client-message"

const small = { fontSize: 13, padding: "9px 14px", borderRadius: 10, border: "1.4px solid var(--dpdp-line)", background: "#fff", color: "var(--dpdp-v)", fontWeight: 700 } as const

export function CopyMessageButton({ name }: { name: string }) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no")
  async function copy() {
    try {
      await navigator.clipboard.writeText(clientMessage(name, signInLink(window.location.origin)))
      setCopied("yes")
    } catch {
      setCopied("failed")
    }
  }
  return (
    <button type="button" onClick={() => void copy()} aria-label={`Copy message for ${name}`} style={small}>
      {copied === "yes" ? "Copied" : copied === "failed" ? "Could not copy" : "Copy message"}
    </button>
  )
}

/** DP-28: copies the weekly update for one client. Nothing is sent by the app. */
export function CopySummaryButton({ name, done, total, signedOff }: { name: string; done: number; total: number; signedOff: boolean }) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no")
  async function copy() {
    try {
      await navigator.clipboard.writeText(weeklySummary({ name, done, total, signedOff }, signInLink(window.location.origin)))
      setCopied("yes")
    } catch {
      setCopied("failed")
    }
  }
  return (
    <button type="button" onClick={() => void copy()} aria-label={`Copy weekly summary for ${name}`} style={{ background: "transparent", color: "var(--dpdp-v)", fontSize: 13, textDecoration: "underline", padding: "4px 0" }}>
      {copied === "yes" ? "Summary copied" : copied === "failed" ? "Could not copy" : "Copy weekly summary"}
    </button>
  )
}

// DP-25: one quiet ask after a client is set up. It shares only the public home page.
function ShareVeridian() {
  const [note, setNote] = useState<string | null>(null)
  async function share() {
    const url = `${window.location.origin}/`
    try {
      if (navigator.share) await navigator.share({ title: "VERIDIAN AI DPDP", url })
      else { await navigator.clipboard.writeText(url); setNote("Link copied") }
    } catch {
      // the person closed the share sheet, or copying is blocked: nothing to say
    }
  }
  return (
    <p style={{ fontSize: 12.5, color: "var(--dpdp-ink3)", margin: "10px 0 0" }}>
      Know another firm that needs this? <button type="button" onClick={() => void share()} style={{ background: "transparent", color: "var(--dpdp-v)", textDecoration: "underline", fontSize: 12.5 }}>Share VERIDIAN AI DPDP</button> {note}
    </p>
  )
}

export function ClientAdded({ name, onDone }: { name: string; onDone: () => void }) {
  const link = signInLink(window.location.origin)
  const message = clientMessage(name, link)
  return (
    <section role="status" className="rounded-2xl border p-5 mb-4 text-left" style={{ background: "var(--dpdp-vL)", borderColor: "var(--dpdp-line)" }}>
      <h3 style={{ fontSize: 17, fontWeight: 700, margin: "0 0 4px", color: "var(--dpdp-ink)" }}>Client added. Now tell them</h3>
      <p style={{ fontSize: 13.5, color: "var(--dpdp-ink2)", margin: "0 0 10px" }}>Nothing has been sent to {name} yet. Send them this message.</p>
      <p style={{ fontSize: 13.5, color: "var(--dpdp-ink)", margin: "0 0 10px", background: "#fff", borderRadius: 10, padding: "10px 12px", overflowWrap: "anywhere" }}>{message}</p>
      <div className="flex gap-2.5 items-center flex-wrap">
        <CopyMessageButton name={name} />
        <a href={whatsappUrl(message)} target="_blank" rel="noopener noreferrer" style={{ ...small, textDecoration: "none" }}>Send on WhatsApp</a>
        <button type="button" onClick={onDone} style={{ background: "transparent", color: "var(--dpdp-ink3)", fontSize: 13.5, textDecoration: "underline", padding: "9px 6px" }}>Done</button>
      </div>
      <ShareVeridian />
    </section>
  )
}
