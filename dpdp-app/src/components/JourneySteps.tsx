// Project DPDP, A4-DP-01 (31 Dec 2026): a firm's start is one numbered journey, shown the same way on each of its three screens.
const STEPS = ["Your account", "Your list", "Your first client"]

/** `skipped` is a step that was put off with "Later": it is not ticked. */
export function JourneySteps({ current, skipped }: { current: 1 | 2 | 3; skipped?: 2 }) {
  return (
    <ol aria-label="Getting started" className="flex gap-x-4 gap-y-1 flex-wrap justify-center p-0 m-0 mb-4" style={{ listStyle: "none", fontSize: 13 }}>
      {STEPS.map((text, i) => {
        const n = i + 1
        return (
          <li key={text} aria-current={n === current ? "step" : undefined} style={{ fontWeight: n === current ? 700 : 500, color: n === current ? "var(--dpdp-v)" : "var(--dpdp-ink3)" }}>
            {n < current && n !== skipped ? "✓" : `${n}.`} {text}
          </li>
        )
      })}
    </ol>
  )
}
