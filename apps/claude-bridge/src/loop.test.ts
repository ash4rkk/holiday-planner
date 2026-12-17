import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runLoop, SLOTS } from './loop'
import type { Planer } from './planer'
import type { LocalJob } from './protocol'

// Pętla pośrednika z udawanym planerem: zadania przychodzą z `next`, przerwania z `aborted`.
// Wykonanie zadania w Agent SDK zastępuje udawane „runJob”, które czeka na przerwanie albo koniec.

const job = (id: string): LocalJob => ({
  id,
  kind: 'chat',
  model: 'claude-opus-5-5',
  effort: 'low',
  system: '',
  tools: [],
  prompt: [{ type: 'text', text: 'co dziś?' }],
  maxTurns: 4,
})

/** Planer z kolejką zadań; `next` bez zadania czeka, aż jakieś dojdzie albo pętla stanie. */
function fakePlaner(jobs: LocalJob[]) {
  const stopped = new Set<string>()
  const planer = {
    next: (signal?: AbortSignal) =>
      new Promise<LocalJob | null>((resolve) => {
        const job = jobs.shift()
        if (job) return resolve(job)
        signal?.addEventListener('abort', () => resolve(null), { once: true })
      }),
    aborted: async (ids: string[]) => ids.filter((id) => stopped.has(id)),
    event: async () => ({ ok: true as const }),
  }
  return { planer: planer as unknown as Planer, stopped }
}

let stop: AbortController
const running = new Map<string, { abort: AbortController; done: () => void }>()
const started: string[] = []
const run = (job: LocalJob, _planer: Planer, abort: AbortController) =>
  new Promise<void>((resolve) => {
    started.push(job.id)
    running.set(job.id, { abort, done: resolve })
    abort.signal.addEventListener('abort', () => resolve(), { once: true })
  }).finally(() => running.delete(job.id))

beforeEach(() => {
  vi.useFakeTimers()
  stop = new AbortController()
  running.clear()
  started.length = 0
})
afterEach(() => {
  stop.abort()
  vi.useRealTimers()
})

describe('pętla pośrednika', () => {
  it(`najwyżej ${SLOTS} zadania naraz; trzecie rusza dopiero po końcu jednego z nich`, async () => {
    const { planer } = fakePlaner([job('a'), job('b'), job('c')])
    void runLoop(planer, stop.signal, run)
    await vi.advanceTimersByTimeAsync(0)
    expect(started).toEqual(['a', 'b'])
    running.get('a')?.done()
    await vi.advanceTimersByTimeAsync(0)
    expect(started).toEqual(['a', 'b', 'c'])
  })

  it('przerwanie przez osobę (z `aborted`) zatrzymuje zadanie na komputerze', async () => {
    const { planer, stopped } = fakePlaner([job('a'), job('b')])
    void runLoop(planer, stop.signal, run)
    await vi.advanceTimersByTimeAsync(0)
    const a = running.get('a')?.abort.signal
    stopped.add('a')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(a?.aborted).toBe(true)
    expect(running.has('a')).toBe(false)
    expect(running.get('b')?.abort.signal.aborted).toBe(false)
  })
})
