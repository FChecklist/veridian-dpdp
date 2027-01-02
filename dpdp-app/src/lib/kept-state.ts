// Project DPDP, DP-33 (30 Dec 2026). Set-up screens must survive the Back key and a refresh.
// useStepState: each step is one browser history entry, so the phone's Back key moves one step inside the app.
// useKeptState: what was typed is kept in this tab (sessionStorage, gone when the tab closes) until it is saved or the person signs out.
import { useCallback, useEffect, useState } from "react"

const PREFIX = "dpdp-kept:"

export function readKept<T>(key: string, fallback: T): T {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeKept(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // storage is full or blocked: the screen still works, only a refresh loses the entry
  }
}

export function dropKept(key: string): void {
  try {
    window.sessionStorage.removeItem(PREFIX + key)
  } catch {
    // nothing to drop
  }
}

/** Sign out: nothing typed by this person stays behind. */
export function dropAllKept(): void {
  try {
    for (const k of Object.keys(window.sessionStorage)) if (k.startsWith(PREFIX)) window.sessionStorage.removeItem(k)
  } catch {
    // nothing to drop
  }
}

export function dropKeptStarting(start: string): void {
  try {
    for (const k of Object.keys(window.sessionStorage)) if (k.startsWith(PREFIX + start)) window.sessionStorage.removeItem(k)
  } catch {
    // nothing to drop
  }
}

/** Call with whoever is signed in, before their screens open: what another person typed in this tab is dropped. */
export function keptBelongsTo(email: string): void {
  const who = email.trim().toLowerCase()
  if (readKept("whose", "") === who) return
  dropAllKept()
  writeKept("whose", who)
}

// DP-05: "Who looks after what?" is still owed after the tab is closed, so this one mark is kept on the device (no typed text in it).
const OWED = "dpdp-owed:"
export function isOwed(key: string): boolean {
  try { return window.localStorage.getItem(OWED + key) === "1" } catch { return false }
}
export function setOwed(key: string, owed: boolean): void {
  try {
    if (owed) window.localStorage.setItem(OWED + key, "1")
    else window.localStorage.removeItem(OWED + key)
  } catch {
    // storage blocked: the screen is shown once, as before
  }
}

export function useKeptState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readKept(key, fallback))
  useEffect(() => { writeKept(key, value) }, [key, value])
  return [value, setValue] as const
}

function fromHistory<T>(name: string, base: T): T {
  const state = typeof window === "undefined" ? null : (window.history.state as Record<string, unknown> | null)
  return state && name in state ? (state[name] as T) : base
}

/** [value, go, back]: go() adds a history entry; the browser Back key and back() return to the one before. */
export function useStepState<T>(name: string, base: T) {
  const [value, setValue] = useState<T>(() => fromHistory(name, base))
  useEffect(() => {
    const onPop = () => setValue(fromHistory(name, base))
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [name, base])
  const go = useCallback((next: T) => {
    window.history.pushState({ ...(window.history.state as object | null), [name]: next }, "")
    setValue(next)
  }, [name])
  const back = useCallback((previous: T) => {
    const state = window.history.state as Record<string, unknown> | null
    if (state && name in state) window.history.back()
    else setValue(previous)
  }, [name])
  return [value, go, back, setValue] as const
}
