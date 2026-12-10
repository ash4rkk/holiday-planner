import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { cardsDigest, changedTitles, changesBody, computeReminders } from './reminders'
import { createCard, readCards, trashCard, updateCard } from './trip-doc'

describe('computeReminders', () => {
  it('godzina lokalna miejsca wyjazdu, domyślne wyprzedzenie wg typu, własne z karty', () => {
    const doc = new Y.Doc()
    createCard(doc, {
      type: 'transport',
      date: '2027-07-14',
      time: '10:00',
      location: { name: 'Lotnisko Chopina' },
    })
    createCard(doc, { type: 'food', date: '2027-07-14', time: '20:00', remindMin: 30 })
    createCard(doc, { type: 'note', date: '2027-07-14', time: '12:00' }) // notatka: bez przypomnienia
    createCard(doc, { type: 'sight', date: '2027-07-14' }) // bez godziny
    const rows = computeReminders(readCards(doc), 'Rzym', 'Europe/Rome')
    expect(rows.map((r) => r.fireAt.toISOString())).toEqual([
      '2027-07-14T05:00:00.000Z', // 10:00 CEST − 3 h
      '2027-07-14T17:30:00.000Z', // 20:00 CEST − 30 min
    ])
    expect(rows[0]?.body).toBe('za 3 h · 10:00 · ⌖ Lotnisko Chopina · Rzym')
    expect(rows[1]?.body).toBe('za 30 min · 20:00 · Rzym')
  })

  it('strefa ma znaczenie (Lizbona = Warszawa − 1 h), także przy zmianie czasu', () => {
    const doc = new Y.Doc()
    createCard(doc, { type: 'transport', date: '2027-03-28', time: '08:00', remindMin: 90 })
    expect(computeReminders(readCards(doc), 'x', 'Europe/Lisbon')[0]?.fireAt.toISOString()).toBe(
      '2027-03-28T05:30:00.000Z',
    )
    expect(computeReminders(readCards(doc), 'x', 'Europe/Warsaw')[0]?.fireAt.toISOString()).toBe(
      '2027-03-28T04:30:00.000Z',
    )
    expect(computeReminders(readCards(doc), 'x', 'Nie/Istnieje')).toEqual([])
  })

  it('domyślne z ustawień zastępują wbudowane; własne z karty wygrywają', () => {
    const doc = new Y.Doc()
    createCard(doc, { type: 'transport', date: '2027-07-14', time: '10:00' })
    createCard(doc, { type: 'sight', date: '2027-07-14', time: '12:00' }) // brak w ustawieniach
    createCard(doc, { type: 'food', date: '2027-07-14', time: '20:00', remindMin: 15 })
    const rows = computeReminders(readCards(doc), 'Rzym', 'Europe/Rome', { transport: 60 })
    expect(rows.map((r) => r.fireAt.toISOString())).toEqual([
      '2027-07-14T07:00:00.000Z', // 10:00 CEST − 1 h
      '2027-07-14T17:45:00.000Z', // 20:00 CEST − 15 min (własne)
    ])
  })
})

describe('zmiany drugiej osoby', () => {
  it('nowe, zmienione i usunięte karty', () => {
    const doc = new Y.Doc()
    const a = createCard(doc, { type: 'sight' }, new Date(), 'Koloseum')
    const b = createCard(doc, { type: 'food' }, new Date(), 'Pizzeria')
    createCard(doc, { type: 'note' }, new Date(), 'Bez zmian')
    const before = cardsDigest(readCards(doc))
    updateCard(doc, a, { time: '10:00' })
    trashCard(doc, b)
    createCard(doc, { type: 'sight' }, new Date(), 'Forum')
    const cards = readCards(doc)
    const titles = changedTitles(before, cardsDigest(cards), cards)
    expect(titles.sort()).toEqual(['Forum', 'Koloseum', 'Pizzeria'])
    expect(changesBody(['a', 'b', 'c', 'd', 'e'])).toBe('a, b i 3 inne')
  })
})

describe('computeReminders — złe wyprzedzenie z dokumentu (BUGS.md #6)', () => {
  it('karta z ułamkiem albo ogromną liczbą jest pomijana, reszta przypomnień zostaje', () => {
    const doc = new Y.Doc()
    const ok = createCard(doc, { type: 'sight', date: '2027-07-14', time: '10:00' })
    const half = createCard(doc, { type: 'sight', date: '2027-07-14', time: '11:00' })
    const huge = createCard(doc, { type: 'sight', date: '2027-07-14', time: '12:00' })
    const negative = createCard(doc, { type: 'sight', date: '2027-07-14', time: '13:00' })
    updateCard(doc, half, { remindMin: 1.5 })
    updateCard(doc, huge, { remindMin: 1e20 })
    updateCard(doc, negative, { remindMin: -30 })
    const rows = computeReminders(readCards(doc), 'Rzym', 'Europe/Rome')
    expect(rows.map((r) => r.cardId)).toEqual([ok])
  })
})

describe('computeReminders — karta, która już się zaczęła (BUGS.md #24)', () => {
  it('karta dopisana po fakcie nie dostaje przypomnienia, przyszła tak', () => {
    const doc = new Y.Doc()
    const past = createCard(doc, { type: 'sight', date: '2027-07-14', time: '09:00' })
    const soon = createCard(doc, { type: 'sight', date: '2027-07-14', time: '11:00' })
    // 10:30 w Rzymie (CEST, UTC+2)
    const now = new Date('2027-07-14T08:30:00Z')
    const rows = computeReminders(readCards(doc), 'Rzym', 'Europe/Rome', undefined, now)
    expect(rows.map((r) => r.cardId)).toEqual([soon])
    expect(rows.map((r) => r.cardId)).not.toContain(past)
  })
})

describe('przypomnienie o bilecie', () => {
  const card = (extra: Record<string, unknown>) =>
    ({
      id: 'p1',
      type: 'sight' as const,
      title: 'Parlament',
      preview: '',
      amounts: [],
      attachmentIds: [],
      pinned: false,
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      arriveEarlyMin: 0,
      createdAt: '',
      updatedAt: '',
      ...extra,
    }) as never

  const booking = (by?: string) => ({
    required: true,
    ...(by && { by }),
    url: 'https://jegy.parlament.hu/',
    checkedAt: '2026-11-30T12:00:00Z',
  })

  it('trzy dni przed terminem, o 10:00 w strefie wyjazdu', () => {
    const rows = computeReminders(
      [card({ booking: booking('2026-12-20') })],
      'Budapeszt',
      'Europe/Budapest',
      {},
      new Date('2026-12-01T09:00:00Z'),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.fireAt.toISOString()).toBe('2026-12-17T09:00:00.000Z') // 10:00 w Budapeszcie
    expect(rows[0]?.body).toContain('bilety do 20 gru')
    expect(rows[0]?.body).toContain('jegy.parlament.hu')
  })

  it('karta z dniem i godziną dostaje oba przypomnienia', () => {
    const rows = computeReminders(
      [card({ booking: booking('2026-12-20'), date: '2026-12-30', time: '15:30' })],
      'Budapeszt',
      'Europe/Budapest',
      { sight: 60 },
      new Date('2026-12-01T09:00:00Z'),
    )
    expect(rows).toHaveLength(2)
    expect(new Set(rows.map((r) => r.cardId)).size).toBe(1)
  })

  it('bez terminu, po terminie, zarezerwowane i bez biletu — nic', () => {
    const now = new Date('2026-12-01T09:00:00Z')
    const args = ['Budapeszt', 'Europe/Budapest', {}, now] as const
    expect(computeReminders([card({ booking: booking() })], ...args)).toEqual([])
    expect(computeReminders([card({ booking: booking('2026-11-10') })], ...args)).toEqual([])
    expect(
      computeReminders([card({ booking: booking('2026-12-20'), status: 'booked' })], ...args),
    ).toEqual([])
    expect(computeReminders([card({})], ...args)).toEqual([])
  })
})

describe('computeReminders — szkic z importu', () => {
  it('nie przypomina o szkicu, dopóki go nikt nie zatwierdzi', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, {
      type: 'transport',
      date: '2027-03-10',
      time: '09:00',
      aiDraft: true,
    })
    expect(computeReminders(readCards(doc), 'x', 'Europe/Warsaw')).toHaveLength(0)
    updateCard(doc, id, { aiDraft: undefined })
    expect(computeReminders(readCards(doc), 'x', 'Europe/Warsaw')).toHaveLength(1)
  })
})
