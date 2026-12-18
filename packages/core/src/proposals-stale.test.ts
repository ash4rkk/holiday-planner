import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { changeStale } from './change-stale'
import {
  applyCardChange,
  type CardChange,
  normalizeChanges,
  normalizePlaceChecks,
} from './proposals'
import { cardLines, createCard, readCards, replaceCardLine, updateCard } from './trip-doc'

// Nieaktualna propozycja zmiany: ktoś zmienił kartę między propozycją AI a „zastosuj”. Zmiana
// pamięta stan „było” (`before`); karta inna niż „było” i inna niż to, co AI chce = nieaktualna.

const trip = { startDate: '2027-07-14', endDate: '2027-07-20' }
const NOW = new Date('2027-05-01T10:00:00Z')

function setup(text: string, fields: Parameters<typeof createCard>[1] = { type: 'sight' }) {
  const doc = new Y.Doc()
  const id = createCard(doc, fields, NOW, text)
  return { doc, id }
}

function propose(doc: Y.Doc, id: string, fields: Record<string, unknown>): CardChange {
  const { changes, rejected } = normalizeChanges(
    { changes: [{ card_id: id, ...fields }] },
    readCards(doc),
    trip,
    { now: NOW, lines: (cardId) => cardLines(doc, cardId) },
  )
  expect(rejected).toEqual([])
  if (!changes[0]) throw new Error('brak zmiany')
  return changes[0]
}

function stale(doc: Y.Doc, change: CardChange) {
  const card = readCards(doc).find((c) => c.id === change.cardId)
  if (!card) throw new Error('brak karty')
  return changeStale(change, card, cardLines(doc, card.id))
}

describe('changeStale', () => {
  it('druga osoba zmieniła godzinę po propozycji: było · teraz · AI chce', () => {
    const { doc, id } = setup('Zamek', { type: 'sight', date: '2027-07-15', time: '10:00' })
    const change = propose(doc, id, { time: '12:00' })
    expect(stale(doc, change)).toEqual([])
    updateCard(doc, id, { time: '11:00' })
    expect(stale(doc, change)).toEqual([
      { label: 'godzina', before: '10:00', now: '11:00', wants: '12:00' },
    ])
  })

  it('zmiana zastosowana ręcznie (to samo, co chce AI) to „zastosowana”, nie „nieaktualna”', () => {
    const { doc, id } = setup('Zamek', { type: 'sight', date: '2027-07-15', time: '10:00' })
    const change = propose(doc, id, { time: '12:00', date: '2027-07-16' })
    updateCard(doc, id, { time: '12:00' })
    expect(stale(doc, change)).toEqual([])
    applyCardChange(doc, change, readCards(doc))
    expect(stale(doc, change)).toEqual([])
  })

  it('stara zapisana zmiana bez „było” — bez ostrzeżenia', () => {
    const { doc, id } = setup('Zamek', { type: 'sight', date: '2027-07-15', time: '10:00' })
    const { before: _, ...old } = propose(doc, id, { time: '12:00' })
    updateCard(doc, id, { time: '11:00' })
    expect(stale(doc, old)).toEqual([])
  })

  it('zmiana innych pól karty nie przeszkadza', () => {
    const { doc, id } = setup('Zamek', { type: 'sight', date: '2027-07-15', time: '10:00' })
    const change = propose(doc, id, { time: '12:00' })
    updateCard(doc, id, { durationMin: 90, pinned: true })
    expect(stale(doc, change)).toEqual([])
  })

  it('tytuł, status, pominięcie i dzień do pomysłów', () => {
    const { doc, id } = setup('Zamek\nopis', {
      type: 'sight',
      date: '2027-07-15',
      skipped: true,
    })
    const change = propose(doc, id, { title: 'Zamek Królewski', status: 'booked', skip: false })
    replaceCardLine(doc, id, 'Zamek', 'Zamek na Wawelu')
    updateCard(doc, id, { status: 'missing', skipped: undefined })
    expect(stale(doc, change)).toEqual([
      { label: 'status', before: 'bez statusu', now: 'do rezerwacji', wants: 'zarezerwowane' },
      { label: 'tytuł', before: 'Zamek', now: 'Zamek na Wawelu', wants: 'Zamek Królewski' },
    ])
    const ideas = propose(doc, id, { to_ideas: true })
    updateCard(doc, id, { date: '2027-07-17' })
    expect(stale(doc, ideas)).toEqual([
      { label: 'dzień', before: '15 lip', now: '17 lip', wants: 'bez dnia' },
    ])
  })

  it('linia treści poprawiona ręcznie po propozycji', () => {
    const { doc, id } = setup('Hotel\nkod: ABC123\nśniadanie 7–10')
    const change = propose(doc, id, { replace_line: [{ old: 'kod: ABC123', new: 'kod: XYZ789' }] })
    expect(stale(doc, change)).toEqual([])
    replaceCardLine(doc, id, 'kod: ABC123', 'kod: QQQ000')
    expect(stale(doc, change)).toEqual([
      { label: 'linia', before: 'kod: ABC123', now: 'linii już nie ma', wants: 'kod: XYZ789' },
    ])
    replaceCardLine(doc, id, 'kod: QQQ000', 'kod: XYZ789')
    expect(stale(doc, change)).toEqual([])
  })

  it('kwota zmieniona ręcznie po propozycji', () => {
    const { doc, id } = setup('Rejs\nbilet /+20 EUR')
    const change = propose(doc, id, {
      replace_amount: { old: { value: 20, currency: 'EUR' }, new: { value: 25, currency: 'EUR' } },
    })
    replaceCardLine(doc, id, 'bilet /+20 EUR', 'bilet /+22 EUR')
    const [row] = stale(doc, change)
    expect(row?.label).toBe('kwota')
    expect(row?.before).toMatch(/^20\s€$/)
    expect(row?.now).toMatch(/^22\s€$/)
    expect(row?.wants).toMatch(/^25\s€$/)
    replaceCardLine(doc, id, 'bilet /+22 EUR', 'bilet /+25 EUR')
    expect(stale(doc, change)).toEqual([])
  })

  it('sprawdzenie miejsca: rezerwacja wpisana ręcznie po propozycji', () => {
    const { doc, id } = setup('Muzeum', { type: 'sight', date: '2027-07-15' })
    const [check] = normalizePlaceChecks(
      { cards: [{ card_id: id, needs_booking: true, booking_by: '2027-07-01' }] },
      readCards(doc),
      NOW,
    ).changes
    if (!check) throw new Error('brak zmiany')
    expect(stale(doc, check)).toEqual([])
    updateCard(doc, id, { booking: { required: false, checkedAt: '2027-05-02T08:00:00Z' } })
    expect(stale(doc, check)).toContainEqual({
      label: 'bilety',
      before: '—',
      now: 'niepotrzebne',
      wants: 'potrzebne · do 1 lip',
    })
  })
})
