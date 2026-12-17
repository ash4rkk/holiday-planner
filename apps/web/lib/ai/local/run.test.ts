import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { TurnSpec } from '../runner'
import type { LocalJob } from './protocol'
import { LocalQueue } from './queue'
import { runLocalTurn, type UsageEntry } from './run'

// Droga `local` wspólnego wejścia do AI z udawanym pośrednikiem: zadanie odbiera ta sama
// kolejka, której używają trasy `/api/ai/local/bridge/*`.

const spec: TurnSpec = {
  kind: 'chat',
  userId: 'u1',
  model: 'claude-opus-5-5',
  effort: 'medium',
  maxTokens: 16000,
  system: [{ text: 'Jesteś asystentem planera.' }, { text: 'Wyjazd: Lizbona', cache: true }],
  history: [
    { role: 'user', content: [{ type: 'text', text: 'gdzie zjeść?' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'W Bistro.' }] },
  ],
  message: [{ type: 'text', text: 'a jutro?\n\npogoda: deszcz' }],
  maxRounds: 6,
}

let queue: LocalQueue
let usage: UsageEntry[]
const record = async (entry: UsageEntry) => {
  usage.push(entry)
}
beforeEach(() => {
  vi.useFakeTimers()
  queue = new LocalQueue()
  usage = []
})
afterEach(() => vi.useRealTimers())

/** Pośrednik czeka na zadanie i odbiera je, gdy tylko się pojawi. */
const pickUp = async () => (await queue.next(25_000)) as LocalJob

describe('droga local', () => {
  it('zadanie ma prompt planera, model, rozumowanie i rozmowę w jednej wiadomości', async () => {
    const got = pickUp()
    const turn = runLocalTurn(spec, {}, { queue, record })
    const job = await got
    expect(job).toMatchObject({ kind: 'chat', model: 'claude-opus-5-5', effort: 'medium' })
    expect(job.system).toBe('Jesteś asystentem planera.\n\nWyjazd: Lizbona')
    expect(job.prompt).toHaveLength(2)
    expect((job.prompt[0] as { text: string }).text).toContain('W Bistro.')
    expect(job.prompt[1]).toEqual({ type: 'text', text: 'a jutro?\n\npogoda: deszcz' })
    await queue.event(job.id, { type: 'done', text: '' })
    await turn
  })

  it('tekst dochodzi na bieżąco, wynik ma źródło local, a zużycie zapisuje się jako local', async () => {
    const got = pickUp()
    const texts: string[] = []
    const turn = runLocalTurn(spec, { onText: (d) => texts.push(d) }, { queue, record })
    const { id } = await got
    await queue.event(id, { type: 'text', delta: 'Jutro ' })
    expect(texts).toEqual(['Jutro '])
    await queue.event(id, { type: 'text', delta: 'muzeum.' })
    await queue.event(id, {
      type: 'done',
      text: 'Jutro muzeum.',
      sources: [{ url: 'https://example.org', title: 'Muzeum' }],
      model: 'claude-opus-5-5',
      usage: { input_tokens: 1200, output_tokens: 300 },
    })
    expect(await turn).toEqual({
      text: 'Jutro muzeum.',
      output: null,
      sources: [{ url: 'https://example.org', title: 'Muzeum' }],
      stop: 'end',
      source: 'local',
    })
    expect(usage).toEqual([
      {
        userId: 'u1',
        kind: 'chat',
        model: 'claude-opus-5-5',
        source: 'local',
        usage: { input_tokens: 1200, output_tokens: 300 },
      },
    ])
  })

  it('bez tokenów od SDK zużycie i tak się zapisuje (liczy się jako odpowiedź)', async () => {
    const got = pickUp()
    const turn = runLocalTurn(spec, {}, { queue, record })
    await queue.event((await got).id, { type: 'done', text: 'ok' })
    await turn
    expect(usage).toMatchObject([{ source: 'local', usage: { input_tokens: 0, output_tokens: 0 } }])
  })

  it('ze schematem wyniku: schemat idzie w zadaniu, a wynik wraca sprawdzony', async () => {
    const output = z.object({ name: z.string() })
    const got = pickUp()
    const turn = runLocalTurn({ ...spec, kind: 'place', output }, {}, { queue, record })
    const job = await got
    expect(job.outputSchema).toMatchObject({
      type: 'object',
      properties: { name: { type: 'string' } },
    })
    await queue.event(job.id, { type: 'done', text: '', output: { name: 'Castelo' } })
    expect((await turn).output).toEqual({ name: 'Castelo' })
  })

  it('pośrednika nie ma: błąd „niedostępny”, bez zapisu zużycia', async () => {
    await expect(runLocalTurn(spec, {}, { queue, record })).rejects.toMatchObject({
      kind: 'unavailable',
    })
    expect(usage).toEqual([])
  })
})
