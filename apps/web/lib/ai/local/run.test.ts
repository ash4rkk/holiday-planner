import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { UsageEntry } from '../budget'
import type { TurnSpec } from '../runner'
import { CHAT_TOOLS } from '../tools'
import type { LocalJob } from './protocol'
import { LocalQueue } from './queue'
import { runLocalTurn } from './run'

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

  it('limit czasu tury (`timeoutMs`) obowiązuje też lokalnego Claude: zadanie przerwane', async () => {
    const got = pickUp()
    const turn = runLocalTurn({ ...spec, timeoutMs: 20_000 }, {}, { queue, record })
    const caught = turn.catch((e) => e)
    const { id } = await got
    await queue.event(id, { type: 'text', delta: 'Szukam' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await caught).toMatchObject({ kind: 'aborted' })
    expect(queue.aborted([id])).toEqual([id])
  })
})

describe('narzędzia planera u lokalnego Claude', () => {
  it('zadanie ma narzędzia planera jako JSON Schema, bez wyszukiwania z API', async () => {
    const got = pickUp()
    const turn = runLocalTurn({ ...spec, tools: CHAT_TOOLS }, {}, { queue, record })
    const job = await got
    expect(job.tools.map((t) => t.name)).toEqual([
      'read_attachment',
      'propose_cards',
      'propose_changes',
      'propose_place_check',
    ])
    const cards = job.tools.find((t) => t.name === 'propose_cards')
    expect(cards?.description).toContain('kart')
    expect(cards?.input_schema).toMatchObject({ type: 'object', required: ['cards'] })
    // Tylko opis, nazwa i schemat — bez pól Messages API (`strict`, `type`).
    expect(Object.keys(cards ?? {}).sort()).toEqual(['description', 'input_schema', 'name'])
    await queue.event(job.id, { type: 'done', text: '' })
    await turn
  })

  it('wywołanie narzędzia trafia do obsługi, a jej wynik wraca do pośrednika', async () => {
    const got = pickUp()
    const calls: unknown[] = []
    const statuses: string[] = []
    const turn = runLocalTurn(
      { ...spec, tools: CHAT_TOOLS },
      {
        onStatus: (s) => statuses.push(s),
        onTool: async (call) => {
          calls.push(call)
          return { content: 'Pokazano propozycji: 1. Czekają na zatwierdzenie osoby.' }
        },
      },
      { queue, record },
    )
    const { id } = await got
    await queue.event(id, { type: 'status', text: 'szukam w sieci…' })
    const reply = await queue.event(id, {
      type: 'tool',
      id: 't1',
      name: 'propose_cards',
      input: { cards: [{ title: 'Oceanarium' }] },
    })
    expect(calls).toEqual([
      { id: 't1', name: 'propose_cards', input: { cards: [{ title: 'Oceanarium' }] } },
    ])
    expect(statuses).toEqual(['szukam w sieci…'])
    expect(reply).toEqual({
      ok: true,
      result: { content: 'Pokazano propozycji: 1. Czekają na zatwierdzenie osoby.' },
    })
    await queue.event(id, { type: 'done', text: 'Proponuję Oceanarium.' })
    expect((await turn).text).toBe('Proponuję Oceanarium.')
  })

  it('PDF z odczytu pliku wraca do pośrednika jako blok dokumentu, błąd jako błąd', async () => {
    const got = pickUp()
    const pdf = {
      type: 'document' as const,
      source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: 'JVBE' },
      title: 'bilet.pdf',
    }
    const turn = runLocalTurn(
      { ...spec, tools: CHAT_TOOLS },
      {
        onTool: async ({ input }) =>
          (input as { id: string }).id === 'a1'
            ? { content: [pdf] }
            : { content: 'nie ma takiego pliku w tym wyjeździe', isError: true },
      },
      { queue, record },
    )
    const { id } = await got
    expect(
      await queue.event(id, {
        type: 'tool',
        id: 't1',
        name: 'read_attachment',
        input: { id: 'a1' },
      }),
    ).toEqual({ ok: true, result: { content: [pdf] } })
    expect(
      await queue.event(id, {
        type: 'tool',
        id: 't2',
        name: 'read_attachment',
        input: { id: 'x' },
      }),
    ).toEqual({
      ok: true,
      result: { content: 'nie ma takiego pliku w tym wyjeździe', isError: true },
    })
    await queue.event(id, { type: 'done', text: '' })
    await turn
  })
})
