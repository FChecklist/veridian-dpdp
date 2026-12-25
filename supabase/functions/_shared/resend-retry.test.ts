import { describe, expect, test } from "bun:test"
import { RESEND_MAX_TRIES, busyWaitMs, sendWithBusyRetry } from "./resend-retry.ts"

function answers(...statuses: number[]) {
  let calls = 0
  const waits: number[] = []
  const send = async () => new Response("{}", { status: statuses[Math.min(calls++, statuses.length - 1)] })
  const sleep = async (ms: number) => { waits.push(ms) }
  return { send, sleep, waits, calls: () => calls }
}

describe("sendWithBusyRetry", () => {
  test("an accepted message is sent once", async () => {
    const a = answers(200)
    expect((await sendWithBusyRetry(a.send, a.sleep)).status).toBe(200)
    expect(a.calls()).toBe(1)
    expect(a.waits).toEqual([])
  })
  test("429 is repeated until accepted", async () => {
    const a = answers(429, 429, 200)
    expect((await sendWithBusyRetry(a.send, a.sleep)).status).toBe(200)
    expect(a.calls()).toBe(3)
    expect(a.waits).toEqual([1000, 2000])
  })
  test("it gives up after the limit and returns the 429", async () => {
    const a = answers(429)
    expect((await sendWithBusyRetry(a.send, a.sleep)).status).toBe(429)
    expect(a.calls()).toBe(RESEND_MAX_TRIES)
  })
  test("other errors are not repeated", async () => {
    for (const status of [400, 422, 500, 503]) {
      const a = answers(status)
      expect((await sendWithBusyRetry(a.send, a.sleep)).status).toBe(status)
      expect(a.calls()).toBe(1)
    }
  })
  test("a network error is not repeated", async () => {
    let calls = 0
    await expect(sendWithBusyRetry(async () => { calls++; throw new Error("reset") }, async () => {})).rejects.toThrow("reset")
    expect(calls).toBe(1)
  })
  test("Retry-After is used and capped", () => {
    expect(busyWaitMs("2", 1)).toBe(2000)
    expect(busyWaitMs("60", 1)).toBe(5000)
    expect(busyWaitMs(null, 3)).toBe(4000)
  })
})
