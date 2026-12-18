import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UsageEntry } from './budget'
import type { LocalJob } from './local/protocol'
import { LocalQueue } from './local/queue'
import { runLocalTurn } from './local/run'
import type { AiPath } from './path'
import { type PlaceQueryDeps, placeQuery } from './place-query'
import type { TurnResult, TurnSpec } from './runner'

// Nazwa miejsca (oryginalna, do geokodera) wybraną drogą: `local` z udawanym pośrednikiem przez
// tę samą kolejkę, której używają trasy pośrednika; `unavailable` — krok pominięty z powodem.

const place = { name: 'Baszta Rybacka', address: 'Budapeszt', near: 'Budapeszt' }

let queue: LocalQueue
let usage: UsageEntry[]
let cache: Map<string, Promise<string | null>>

/** Prosta pamięć jak `memoCache`: błąd nie zostaje. */
const memo = (key: string, load: () => Promise<string | null>) => {
  const hit = cache.get(key)
  if (hit) return hit
  const value = load()
  cache.set(key, value)
  value.catch(() => cache.delete(key))
  return value
}

const localRun = (spec: TurnSpec) =>
  runLocalTurn(spec, {}, { queue, record: async (e) => void usage.push(e) })

function deps(path: AiPath, run: PlaceQueryDeps['run'] = localRun): PlaceQueryDeps {
  const gate = async () =>
    path === 'unavailable' ? { closed: 'local-unavailable' as const } : { via: path }
  return { gate, run, cache: memo, model: 'claude-haiku-5-5' }
}

/** Pośrednik odbiera zadanie i oddaje wynik ze schematem. */
async function bridgeAnswers(query: string | null) {
  const job = (await queue.next(25_000)) as LocalJob
  await queue.event(job.id, { type: 'done', text: '', output: { query } })
  return job
}

beforeEach(() => {
  vi.useFakeTimers()
  queue = new LocalQueue()
  usage = []
  cache = new Map()
})
afterEach(() => vi.useRealTimers())

describe('nazwa miejsca drogą local', () => {
  it('zadanie idzie do pośrednika małym modelem ze schematem, wynik wraca jako zapytanie', async () => {
    const got = bridgeAnswers('Halászbástya, Budapest')
    const result = placeQuery(place, 'u1', deps('local'))
    const job = await got
    expect(job).toMatchObject({ kind: 'place', model: 'claude-haiku-5-5', effort: 'low' })
    expect(job.outputSchema).toMatchObject({ properties: { query: {} } })
    expect(await result).toEqual({ query: 'Halászbástya, Budapest' })
    expect(usage).toMatchObject([{ userId: 'u1', kind: 'place', source: 'local' }])
  })

  it('nieznane miejsce (null) — bez zapytania i bez powodu', async () => {
    const got = bridgeAnswers(null)
    const result = placeQuery(place, 'u1', deps('local'))
    await got
    expect(await result).toEqual({})
  })

  it('pośrednik odpada w trakcie — krok pominięty z powodem, nic nie zostaje w pamięci', async () => {
    const got = queue.next(25_000) as Promise<LocalJob>
    const result = placeQuery(place, 'u1', deps('local'))
    const job = await got
    await queue.event(job.id, { type: 'error', kind: 'limit', message: 'limit subskrypcji' })
    expect(await result).toEqual({ skipped: 'local-unavailable' })
    expect(cache.size).toBe(0)
  })

  it('pośrednik nie zdąży w limicie czasu — bez zapytania, ale nie „niepołączony”', async () => {
    const got = queue.next(25_000) as Promise<LocalJob>
    const result = placeQuery(place, 'u1', deps('local'))
    await got
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await result).toEqual({})
  })
})

describe('nazwa miejsca, gdy lokalny Claude niepołączony', () => {
  it('nic nie idzie przez API: krok pominięty z powodem', async () => {
    const run = vi.fn()
    expect(await placeQuery(place, 'u1', deps('unavailable', run))).toEqual({
      skipped: 'local-unavailable',
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('zapamiętana nazwa działa bez względu na drogę', async () => {
    const api = vi.fn(
      async (spec: TurnSpec): Promise<TurnResult> => ({
        text: '',
        output: { query: 'Halászbástya, Budapest' },
        sources: [],
        stop: 'end',
        source: spec.via ?? 'api',
      }),
    )
    expect(await placeQuery(place, 'u1', deps('api', api))).toEqual({
      query: 'Halászbástya, Budapest',
    })
    expect(api.mock.calls[0]?.[0].via).toBe('api')
    expect(await placeQuery(place, 'u2', deps('unavailable', api))).toEqual({
      query: 'Halászbástya, Budapest',
    })
    expect(api).toHaveBeenCalledTimes(1)
  })
})

describe('nazwa miejsca drogą api', () => {
  const answer = (over: Partial<TurnResult>) => async (): Promise<TurnResult> => ({
    text: '',
    output: null,
    sources: [],
    stop: 'end',
    source: 'api',
    ...over,
  })

  it('limit miesięczny albo błąd — bez zapytania i bez powodu', async () => {
    expect(await placeQuery(place, null, deps('api', answer({ stop: 'budget' })))).toEqual({})
    const failing = async () => {
      throw new Error('sieć')
    }
    expect(await placeQuery(place, null, deps('api', failing))).toEqual({})
  })

  it('pusta nazwa — bez AI', async () => {
    const run = vi.fn()
    expect(await placeQuery({ name: '  ' }, null, deps('api', run))).toEqual({})
    expect(run).not.toHaveBeenCalled()
  })
})
