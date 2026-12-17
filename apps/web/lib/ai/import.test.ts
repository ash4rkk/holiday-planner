import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UsageEntry } from './budget'
import { importSpec, toDraft } from './import'
import type { LocalJob } from './local/protocol'
import { LocalQueue } from './local/queue'
import { runLocalTurn } from './local/run'

// Import zdjęcia albo PDF-u drogą `local`: udawany pośrednik odbiera zadanie z tej samej kolejki,
// której używają trasy `/api/ai/local/bridge/*`, i odsyła ustrukturyzowany wynik.

const trip = {
  title: 'Budapeszt',
  startDate: '2027-05-01',
  endDate: '2027-05-05',
  currencies: ['HUF'],
}
const file = {
  name: 'bilet.jpg',
  block: {
    type: 'image' as const,
    source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: 'AAAA' },
  },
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

const pickUp = async () => (await queue.next(25_000)) as LocalJob

/** Geokoder na niby: pinezka tylko dla znanych miejsc. */
const geocode = async (text: string) =>
  text.startsWith('Keleti') ? { lat: 47.5, lng: 19.08 } : null

const ticket = {
  type: 'transport',
  title: 'Pociąg Wiedeń → Budapeszt',
  date: '2027-05-02',
  time: '22:10',
  end_time: null,
  end_date: null,
  location_name: 'Wien Hbf',
  location_address: null,
  destination_name: 'Keleti',
  destination_address: 'Budapeszt',
  amount: { value: 39.999, currency: 'eur ' },
  details: [
    { label: 'pociąg', value: 'EN 40467 · 22:10 → 06:30' },
    { label: 'cena', value: '/+40 EUR' },
  ],
  notes: 'miejsce 45',
}

describe('import przez lokalnego Claude', () => {
  it('zadanie ma plik jako blok treści i schemat wyniku', async () => {
    const got = pickUp()
    const turn = runLocalTurn(
      importSpec({
        trip,
        file,
        now: '2027-04-20 12:00',
        userId: 'u1',
        model: 'claude-opus-5-5',
        via: 'local',
      }),
      {},
      { queue, record },
    )
    const job = await got
    expect(job.kind).toBe('import')
    expect(job.prompt[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' },
    })
    expect((job.prompt[1] as { text: string }).text).toContain('Plik: bilet.jpg')
    expect(job.outputSchema).toMatchObject({
      type: 'object',
      properties: { type: { enum: expect.arrayContaining(['transport', 'stay']) } },
    })
    await queue.event(job.id, { type: 'done', text: '', output: ticket })
    const result = await turn
    expect(result.source).toBe('local')
    expect(usage).toMatchObject([{ kind: 'import', source: 'local' }])
  })

  it('wynik przechodzi tę samą walidację pól co przy API', async () => {
    const got = pickUp()
    const turn = runLocalTurn(
      importSpec({
        trip,
        file,
        now: '2027-04-20 12:00',
        userId: 'u1',
        model: 'claude-opus-5-5',
        via: 'local',
      }),
      {},
      { queue, record },
    )
    const job = await got
    await queue.event(job.id, {
      type: 'done',
      text: '',
      output: { ...ticket, date: '2 maja', time: '22:10' },
    })
    const { output } = await turn
    expect(output).not.toBeNull()
    const draft = await toDraft(output as NonNullable<typeof output>, file.name, geocode)
    // Zła data odpada, kwota z poprawioną walutą i zaokrągleniem, `/+` znika z tekstu.
    expect(draft).toMatchObject({
      type: 'transport',
      time: '22:10',
      amount: { value: 40, currency: 'EUR' },
      details: [{ label: 'pociąg', value: 'EN 40467 · 22:10 → 06:30' }],
      notes: 'miejsce 45',
      location: { name: 'Wien Hbf' },
      destination: { name: 'Keleti', address: 'Budapeszt', lat: 47.5, lng: 19.08 },
    })
    expect(draft.date).toBeUndefined()
    // Przyjazd z opisu („22:10 → 06:30”), bez daty odjazdu nie ma nocnego przesunięcia.
    expect(draft.endTime).toBe('06:30')
    expect(draft.endDate).toBeUndefined()
    expect(draft.location?.lat).toBeUndefined()
  })

  it('nocny przejazd: przyjazd przed odjazdem = następny dzień', async () => {
    const draft = await toDraft(ticket as never, file.name, geocode)
    expect(draft).toMatchObject({ date: '2027-05-02', endTime: '06:30', endDate: '2027-05-03' })
  })

  it('wynik niezgodny ze schematem: brak szkicu', async () => {
    const got = pickUp()
    const turn = runLocalTurn(
      importSpec({
        trip,
        file,
        now: '2027-04-20 12:00',
        userId: 'u1',
        model: 'claude-opus-5-5',
        via: 'local',
      }),
      {},
      { queue, record },
    )
    const job = await got
    await queue.event(job.id, { type: 'done', text: '', output: { title: 'coś' } })
    expect((await turn).output).toBeNull()
  })
})
