import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { secretMatches } from './config'
import type { LocalJob } from './protocol'
import {
  LocalError,
  LocalQueue,
  MAX_RUNNING,
  PICKUP_MS,
  POLL_MS,
  SEEN_MS,
  SILENCE_MS,
} from './queue'

// Kolejka lokalnego Claude z udawanym pośrednikiem: ta sama warstwa, której używają trasy
// `/api/ai/local/bridge/*` (next, event, aborted).

const job: Omit<LocalJob, 'id'> = {
  kind: 'chat',
  model: 'claude-opus-5-5',
  effort: 'low',
  system: 'prompt planera',
  tools: [],
  prompt: [{ type: 'text', text: 'co dziś?' }],
  maxTurns: 10,
}

let clock = 0
let queue: LocalQueue
beforeEach(() => {
  vi.useFakeTimers()
  clock = 1_000_000
  queue = new LocalQueue(() => clock)
})
afterEach(() => vi.useRealTimers())

/** Pośrednik pyta o zadanie (długie zapytanie) — jak `GET /api/ai/local/bridge/next`. */
const poll = (wait = 25_000) => queue.next(wait)

describe('połączenie', () => {
  it('bez pośrednika nie jest połączony, a zadanie od razu kończy się „niedostępny”', async () => {
    expect(queue.connected()).toBe(false)
    await expect(queue.submit(job)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('każde zapytanie odświeża „połączony”, a po ciszy dłuższej niż SEEN_MS wygasa', async () => {
    const waiting = poll(10)
    expect(queue.connected()).toBe(true)
    await vi.advanceTimersByTimeAsync(10)
    expect(await waiting).toBeNull()
    clock += SEEN_MS - 1
    expect(queue.connected()).toBe(true)
    clock += 2
    expect(queue.connected()).toBe(false)
  })

  it('samo wygaśnięcie długiego zapytania nie odświeża „połączony” — znika po SEEN_MS od zapytania', async () => {
    // Pośrednik wyłączony zaraz po zapytaniu: przerwanie nie doszło przez tunel, zapytanie wisi.
    const waiting = poll(POLL_MS)
    clock += POLL_MS
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(await waiting).toBeNull()
    clock += SEEN_MS - POLL_MS - 1
    expect(queue.connected()).toBe(true)
    clock += 2
    expect(queue.connected()).toBe(false)
  })
})

describe('zadanie', () => {
  it('pośrednik odbiera zadanie, tekst trafia do wywołania zwrotnego, wynik ma treść końcową', async () => {
    const waiting = poll()
    const texts: string[] = []
    const answer = queue.submit(job, { onText: (d) => texts.push(d) })
    const got = await waiting
    expect(got).toMatchObject({ kind: 'chat', system: 'prompt planera' })
    const id = (got as LocalJob).id
    expect(await queue.event(id, { type: 'text', delta: 'Dzień ' })).toEqual({ ok: true })
    await queue.event(id, { type: 'text', delta: 'dobry' })
    await queue.event(id, { type: 'done', text: 'Dzień dobry', output: { a: 1 } })
    expect(texts.join('')).toBe('Dzień dobry')
    await expect(answer).resolves.toMatchObject({ text: 'Dzień dobry', output: { a: 1 } })
  })

  it('wywołanie narzędzia trafia do obsługi, a wynik wraca w odpowiedzi do pośrednika', async () => {
    const waiting = poll()
    const onTool = vi.fn(async () => ({ content: 'Pokazano propozycji: 1.' }))
    const answer = queue.submit(job, { onTool })
    const id = ((await waiting) as LocalJob).id
    const reply = await queue.event(id, {
      type: 'tool',
      id: 't1',
      name: 'propose_cards',
      input: { cards: [] },
    })
    expect(onTool).toHaveBeenCalledWith({ id: 't1', name: 'propose_cards', input: { cards: [] } })
    expect(reply).toEqual({ ok: true, result: { content: 'Pokazano propozycji: 1.' } })
    await queue.event(id, { type: 'done', text: 'gotowe' })
    await answer
  })

  it('nieodebrane w PICKUP_MS kończy się błędem „rozłączony”', async () => {
    const waiting = poll(1)
    await vi.advanceTimersByTimeAsync(1)
    await waiting
    const answer = queue.submit(job)
    const caught = answer.catch((e: LocalError) => e)
    await vi.advanceTimersByTimeAsync(PICKUP_MS)
    expect(await caught).toMatchObject({ kind: 'disconnected' })
  })

  it('pośrednik znika w trakcie: tekst już doszedł, a zadanie kończy się „rozłączony”', async () => {
    const waiting = poll()
    const texts: string[] = []
    const answer = queue.submit(job, { onText: (d) => texts.push(d) })
    const id = ((await waiting) as LocalJob).id
    await queue.event(id, { type: 'text', delta: 'Najpierw' })
    const caught = answer.catch((e: LocalError) => e)
    await vi.advanceTimersByTimeAsync(SILENCE_MS)
    expect(await caught).toMatchObject({ kind: 'disconnected' })
    expect(texts).toEqual(['Najpierw'])
    // Spóźnione zdarzenie: zadanie już nie trwa, pośrednik ma przerwać.
    expect(await queue.event(id, { type: 'text', delta: 'x' })).toEqual({
      ok: false,
      aborted: true,
    })
  })

  it('ping podtrzymuje zadanie, a obsługa narzędzia nie liczy się jako cisza', async () => {
    const waiting = poll()
    let release: () => void = () => {}
    const onTool = () =>
      new Promise<{ content: string }>((r) => {
        release = () => r({ content: 'ok' })
      })
    const answer = queue.submit(job, { onTool })
    const id = ((await waiting) as LocalJob).id
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1)
    await queue.event(id, { type: 'ping' })
    const reply = queue.event(id, { type: 'tool', id: 't', name: 'read_attachment', input: {} })
    await vi.advanceTimersByTimeAsync(SILENCE_MS * 2)
    release()
    expect(await reply).toEqual({ ok: true, result: { content: 'ok' } })
    await queue.event(id, { type: 'done', text: 'ok' })
    await expect(answer).resolves.toMatchObject({ text: 'ok' })
  })

  it('limit subskrypcji zgłoszony przez pośrednika kończy zadanie z tym rodzajem', async () => {
    const waiting = poll()
    const answer = queue.submit(job)
    const id = ((await waiting) as LocalJob).id
    await queue.event(id, { type: 'error', kind: 'limit', message: 'five_hour' })
    await expect(answer).rejects.toMatchObject({ kind: 'limit' })
  })

  it('przerwanie przez osobę dociera do pośrednika', async () => {
    const waiting = poll()
    const controller = new AbortController()
    const answer = queue.submit(job, { signal: controller.signal })
    const id = ((await waiting) as LocalJob).id
    expect(queue.aborted([id])).toEqual([])
    controller.abort()
    await expect(answer).rejects.toBeInstanceOf(LocalError)
    expect(queue.aborted([id])).toEqual([id])
    expect(await queue.event(id, { type: 'ping' })).toEqual({ ok: false, aborted: true })
  })

  it(`najwyżej ${MAX_RUNNING} zadania naraz; trzecie czeka i rusza po zakończeniu pierwszego`, async () => {
    const first = poll()
    const a = queue.submit(job)
    const second = poll()
    const b = queue.submit(job)
    const ids = [((await first) as LocalJob).id, ((await second) as LocalJob).id]
    let picked = false
    const third = poll().then((j) => {
      picked = true
      return j
    })
    const c = queue.submit(job)
    await vi.advanceTimersByTimeAsync(0)
    expect(picked).toBe(false)
    await queue.event(ids[0] as string, { type: 'done', text: 'a' })
    const got = (await third) as LocalJob
    expect(got.id).not.toBe(ids[0])
    await queue.event(ids[1] as string, { type: 'done', text: 'b' })
    await queue.event(got.id, { type: 'done', text: 'c' })
    expect((await Promise.all([a, b, c])).map((r) => r.text)).toEqual(['a', 'b', 'c'])
  })
})

describe('trzecie zadanie przy dwóch trwających', () => {
  it('czeka dłużej niż PICKUP_MS, gdy oba miejsca są zajęte, i rusza po zwolnieniu', async () => {
    const first = poll()
    const a = queue.submit(job)
    const second = poll()
    const b = queue.submit(job)
    const ids = [((await first) as LocalJob).id, ((await second) as LocalJob).id]
    const c = queue.submit(job)
    let failed: unknown
    c.catch((e) => {
      failed = e
    })
    // Dwie długie odpowiedzi (pośrednik pinguje), trzecie zadanie stoi w kolejce.
    for (let t = 0; t < 3; t++) {
      clock += 15_000
      await vi.advanceTimersByTimeAsync(15_000)
      for (const id of ids) await queue.event(id, { type: 'ping' })
    }
    expect(failed).toBeUndefined()
    const third = poll()
    await queue.event(ids[0] as string, { type: 'done', text: 'a' })
    const got = (await third) as LocalJob
    await queue.event(ids[1] as string, { type: 'done', text: 'b' })
    await queue.event(got.id, { type: 'done', text: 'c' })
    expect((await Promise.all([a, b, c])).map((r) => r.text)).toEqual(['a', 'b', 'c'])
  })

  it('po zwolnieniu miejsca nieodebrane w PICKUP_MS kończy się „rozłączony”', async () => {
    const first = poll()
    const a = queue.submit(job)
    const second = poll()
    const b = queue.submit(job)
    const ids = [((await first) as LocalJob).id, ((await second) as LocalJob).id]
    const c = queue.submit(job).catch((e: LocalError) => e)
    clock += PICKUP_MS
    await vi.advanceTimersByTimeAsync(PICKUP_MS)
    for (const id of ids) await queue.event(id, { type: 'ping' })
    await queue.event(ids[0] as string, { type: 'done', text: 'a' })
    // Wolne miejsce, ale pośrednik nie pyta o zadanie.
    await vi.advanceTimersByTimeAsync(PICKUP_MS)
    expect(await c).toMatchObject({ kind: 'disconnected' })
    await queue.event(ids[1] as string, { type: 'done', text: 'b' })
    await Promise.all([a, b])
  })
})

describe('sekret pośrednika', () => {
  const env = { LOCAL_CLAUDE_SECRET: 'tajne-haslo' } as unknown as NodeJS.ProcessEnv
  it('przyjmuje tylko właściwy sekret', () => {
    expect(secretMatches('tajne-haslo', env)).toBe(true)
    expect(secretMatches('tajne-hasl0', env)).toBe(false)
    expect(secretMatches('', env)).toBe(false)
    expect(secretMatches(null, env)).toBe(false)
  })
  it('bez sekretu na serwerze nikogo nie wpuszcza', () => {
    expect(secretMatches('cokolwiek', {} as NodeJS.ProcessEnv)).toBe(false)
  })
})
