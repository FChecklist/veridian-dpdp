import "./onepage/dpdp-onepage-tokens.css"
import { useEffect, useState } from "react"
import { AnswerForm } from "@/components/AnswerForm"
import { GuidedError } from "@/components/GuidedError"
import { fetchMyAnswers, submitMyAnswers, type AnswerItem } from "@/lib/answers"
import type { DpdpClient } from "@/lib/client"

// The signed-in person's own answers. Shows nothing when there is no line to ask about, or when the database does not
// have these functions yet (before 0779 is applied).
export function MyAnswers({ client, orgId, version, onSaved }: { client: DpdpClient; orgId: string; version: unknown; onSaved: () => Promise<void> }) {
  const [items, setItems] = useState<AnswerItem[]>([])
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchMyAnswers(client, orgId).then(
      (x) => { if (!cancelled) setItems(Array.isArray(x) ? x : []) },
      () => { if (!cancelled) setItems([]) },
    )
    return () => { cancelled = true }
  }, [client, orgId, version])

  if (items.length === 0) return null
  return (
    <div className="dpdp-onepage">
      <div className="max-w-[1240px] mx-auto px-5 pt-4">
        <section className="rounded-[22px] border p-6" style={{ background: "var(--dpdp-card)", borderColor: "var(--dpdp-line)" }} aria-labelledby="my-answers-h">
          <h2 id="my-answers-h" style={{ fontFamily: "Sora, sans-serif", fontSize: 20, fontWeight: 700, margin: "0 0 10px", color: "var(--dpdp-ink)" }}>What do you hold?</h2>
          <AnswerForm
            key={items.map((i) => i.id).join()}
            items={items}
            onSubmit={async (answers) => {
              setError(null); setSaved(false)
              try {
                await submitMyAnswers(client, orgId, answers)
                setSaved(true)
                await onSaved()
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              }
            }}
          />
          {saved && <p role="status" style={{ fontSize: 13.5, margin: "8px 0 0" }}>Your answers are saved.</p>}
          {error && <GuidedError message={error} inline />}
        </section>
      </div>
    </div>
  )
}
