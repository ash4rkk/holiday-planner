import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  normalizeChanges,
  normalizePlaceChecks,
  normalizeProposals,
  rejectionsNote,
} from './proposals'
import { createCard, readCards, trashCard } from './trip-doc'

// Odrzucone pola wracają do modelu z powodem (osoba ich nie widzi) — inaczej model opisywał w tekście
// zmiany, których pod spodem nie było.

const trip = { startDate: '2027-07-14', endDate: '2027-07-20' }

describe('normalizeChanges: powody odrzuceń', () => {
  const setup = () => {
    const doc = new Y.Doc()
    const plain = createCard(doc, { type: 'sight', date: '2027-07-14' }, new Date(), 'Pena')
    const priced = createCard(doc, { type: 'sight' }, new Date(), 'Bilety /+120')
    const gone = createCard(doc, { type: 'food' }, new Date(), 'Usunięta')
    trashCard(doc, gone)
    return { cards: readCards(doc), plain, priced, gone }
  }
  const rejectedFor = (change: (id: string) => object) => {
    const { cards, plain } = setup()
    return normalizeChanges({ changes: [change(plain)] }, cards, trip).rejected
  }

  it('nie ma takiej karty (nieznane id albo w koszu)', () => {
    const { cards, gone } = setup()
    const { changes, rejected } = normalizeChanges(
      {
        changes: [
          { card_id: 'nie-ma', time: '10:00' },
          { card_id: gone, time: '10:00' },
        ],
      },
      cards,
      trip,
    )
    expect(changes).toEqual([])
    expect(rejected).toEqual([
      { index: 0, field: 'card_id', reason: 'nie ma takiej karty' },
      { index: 1, field: 'card_id', reason: 'nie ma takiej karty' },
    ])
  })

  it('karta ma już kwotę', () => {
    const { cards, priced } = setup()
    const { rejected } = normalizeChanges({ changes: [{ card_id: priced, amount: 300 }] }, cards)
    expect(rejected).toContainEqual({
      index: 0,
      field: 'amount',
      reason: 'karta ma już kwotę — zmień ją polem replace_amount',
    })
  })

  it('zły format godziny, daty, czasu trwania, statusu i waluty', () => {
    expect(rejectedFor((plain) => ({ card_id: plain, time: '9:30' }))).toContainEqual({
      index: 0,
      field: 'time',
      reason: 'godzina w formacie HH:MM',
    })
    expect(rejectedFor((plain) => ({ card_id: plain, date: '14.07.2027' }))).toContainEqual({
      index: 0,
      field: 'date',
      reason: 'data w formacie RRRR-MM-DD',
    })
    expect(rejectedFor((plain) => ({ card_id: plain, duration_min: 2000 }))).toContainEqual({
      index: 0,
      field: 'duration_min',
      reason: 'czas trwania w minutach, od 1 do 1440',
    })
    expect(rejectedFor((plain) => ({ card_id: plain, status: 'cancelled' }))).toContainEqual({
      index: 0,
      field: 'status',
      reason: 'status tylko missing, booked albo none',
    })
    expect(
      rejectedFor((plain) => ({ card_id: plain, amount: 20, currency: 'euro' })),
    ).toContainEqual({
      index: 0,
      field: 'currency',
      reason: 'waluta jako trzyliterowy kod ISO, np. EUR',
    })
    expect(rejectedFor((plain) => ({ card_id: plain, amount: -5 }))).toContainEqual({
      index: 0,
      field: 'amount',
      reason: 'kwota większa od zera',
    })
  })

  it('data poza wyjazdem', () => {
    expect(rejectedFor((plain) => ({ card_id: plain, date: '2027-08-01' }))).toContainEqual({
      index: 0,
      field: 'date',
      reason: 'data poza wyjazdem (2027-07-14 – 2027-07-20)',
    })
  })

  it('składnia kwoty w dopisku: tekst zostaje, kwota nie', () => {
    const { cards, plain } = setup()
    const { changes, rejected } = normalizeChanges(
      { changes: [{ card_id: plain, append_text: 'bilety w kasie /+20 EUR' }] },
      cards,
      trip,
    )
    expect(changes[0]?.appendText).toBe('bilety w kasie')
    expect(rejected).toContainEqual({
      index: 0,
      field: 'append_text',
      reason: 'kwota tylko w polu amount — składnię /+ usunięto z tekstu',
    })
  })

  it('dobre pola zostają, gdy inne odpadają', () => {
    const { cards, plain } = setup()
    const { changes, rejected } = normalizeChanges(
      { changes: [{ card_id: plain, time: '10:00', status: 'cancelled' }] },
      cards,
      trip,
    )
    expect(changes).toEqual([{ cardId: plain, time: '10:00', before: { time: null } }])
    expect(rejected).toHaveLength(1)
  })

  it('zmiana bez żadnego pola i ponad limit', () => {
    const { cards, plain } = setup()
    const { rejected } = normalizeChanges(
      {
        changes: [
          { card_id: plain, reason: 'nic', time: null, date: null },
          ...Array.from({ length: 8 }, () => ({ card_id: plain, time: '11:00' })),
        ],
      },
      cards,
      trip,
    )
    expect(rejected).toEqual([
      { index: 8, field: '', reason: 'najwyżej 8 naraz — ta pominięta' },
      { index: 0, field: '', reason: 'zmiana bez żadnego pola do zmiany' },
    ])
  })
})

describe('normalizeProposals: powody odrzuceń', () => {
  const rejectedFor = (card: object) => normalizeProposals({ cards: [card] }, trip).rejected

  it('brak tytułu', () => {
    const { cards, rejected } = normalizeProposals({ cards: [{ type: 'sight', title: '' }] }, trip)
    expect(cards).toEqual([])
    expect(rejected).toEqual([{ index: 0, field: 'title', reason: 'brak tytułu' }])
  })

  it('data poza wyjazdem i zły format daty: karta zostaje pomysłem', () => {
    const out = normalizeProposals({ cards: [{ title: 'Pena', date: '2027-08-01' }] }, trip)
    expect(out.cards[0]?.date).toBeUndefined()
    expect(out.rejected).toContainEqual({
      index: 0,
      field: 'date',
      reason: 'data poza wyjazdem (2027-07-14 – 2027-07-20) — karta będzie pomysłem bez dnia',
    })
    expect(rejectedFor({ title: 'Pena', date: '1.08' })).toContainEqual({
      index: 0,
      field: 'date',
      reason: 'data w formacie RRRR-MM-DD',
    })
  })

  it('godzina: zły format i godzina bez dnia', () => {
    expect(rejectedFor({ title: 'Pena', date: '2027-07-14', time: '9:30' })).toContainEqual({
      index: 0,
      field: 'time',
      reason: 'godzina w formacie HH:MM',
    })
    expect(rejectedFor({ title: 'Pena', time: '09:30' })).toContainEqual({
      index: 0,
      field: 'time',
      reason: 'godzina bez dnia — pomysł nie ma godziny',
    })
  })

  it('przyjazd i cel tylko dla transportu', () => {
    const rejected = rejectedFor({
      type: 'sight',
      title: 'Pena',
      date: '2027-07-14',
      time: '10:00',
      end_time: '12:00',
      destination: 'Lizbona',
    })
    expect(rejected).toContainEqual({
      index: 0,
      field: 'end_time',
      reason: 'przyjazd tylko dla transportu z dniem i godziną odjazdu',
    })
    expect(rejected).toContainEqual({
      index: 0,
      field: 'destination',
      reason: 'cel tylko dla transportu',
    })
  })

  it('kwota, waluta, czas trwania, link, typ i składnia /+ w tekście', () => {
    expect(rejectedFor({ title: 'Pena', amount: 20, currency: 'euro' })).toContainEqual({
      index: 0,
      field: 'currency',
      reason: 'waluta jako trzyliterowy kod ISO, np. EUR',
    })
    expect(rejectedFor({ title: 'Pena', amount: 0 })).toContainEqual({
      index: 0,
      field: 'amount',
      reason: 'kwota większa od zera',
    })
    expect(rejectedFor({ title: 'Pena', duration_min: 0 })).toContainEqual({
      index: 0,
      field: 'duration_min',
      reason: 'czas trwania w minutach, od 1 do 1440',
    })
    expect(rejectedFor({ title: 'Pena', tickets_url: 'javascript:alert(1)' })).toContainEqual({
      index: 0,
      field: 'tickets_url',
      reason: 'link tylko http(s)',
    })
    expect(rejectedFor({ type: 'museum', title: 'Pena' })).toContainEqual({
      index: 0,
      field: 'type',
      reason: 'typ spoza listy — karta będzie notatką',
    })
    expect(rejectedFor({ title: 'Pena', notes: 'drogo /+500 EUR' })).toContainEqual({
      index: 0,
      field: 'notes',
      reason: 'kwota tylko w polu amount — składnię /+ usunięto z tekstu',
    })
    expect(rejectedFor({ title: 'Pena', variant_of: 'zły id!' })).toContainEqual({
      index: 0,
      field: 'variant_of',
      reason: 'nie ma takiej karty',
    })
  })

  it('poprawna karta niczego nie odrzuca', () => {
    expect(
      rejectedFor({
        type: 'sight',
        title: 'Pena',
        date: '2027-07-14',
        time: '10:00',
        end_time: null,
        duration_min: 90,
        amount: 20,
        currency: 'EUR',
        tickets_url: 'https://parquesdesintra.pt',
        variant_of: null,
      }),
    ).toEqual([])
  })
})

describe('normalizePlaceChecks: powody odrzuceń', () => {
  const setup = () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight', date: '2027-07-14' }, new Date(), 'Muzeum')
    return { cards: readCards(doc), id }
  }
  const check = (fields: object) => ({
    week: ['', '', '', '', '', '', ''],
    exceptions: [],
    note: '',
    source: '',
    needs_booking: true,
    tickets_url: '',
    booking_by: '',
    booking_note: '',
    ...fields,
  })

  it('nie ma takiej karty', () => {
    const { cards } = setup()
    expect(normalizePlaceChecks({ cards: [check({ card_id: 'nie-ma' })] }, cards).rejected).toEqual(
      [{ index: 0, field: 'card_id', reason: 'nie ma takiej karty' }],
    )
  })

  it('nieczytelne godziny, zły termin i zły link kasy', () => {
    const { cards, id } = setup()
    const { changes, rejected } = normalizePlaceChecks(
      {
        cards: [
          check({
            card_id: id,
            week: ['zwykle rano', '', '', '', '', '', ''],
            tickets_url: 'ftp://kasa',
            booking_by: '5 maja',
          }),
        ],
      },
      cards,
    )
    expect(changes[0]?.booking?.required).toBe(true)
    expect(rejected).toEqual([
      {
        index: 0,
        field: 'week',
        reason: 'godziny nieczytelne — przedziały HH:MM-HH:MM albo „24h”',
      },
      { index: 0, field: 'tickets_url', reason: 'link tylko http(s)' },
      { index: 0, field: 'booking_by', reason: 'data w formacie RRRR-MM-DD' },
    ])
  })
})

describe('rejectionsNote', () => {
  it('wymienia odrzucenia po polsku dla modelu; pusto, gdy nic nie odpadło', () => {
    expect(
      rejectionsNote('zmiana', [
        { index: 0, field: 'amount', reason: 'karta ma już kwotę' },
        { index: 2, field: '', reason: 'zmiana bez żadnego pola do zmiany' },
      ]),
    ).toBe(
      'Odrzucone (osoba ich nie widzi — nie opisuj ich jako propozycji):\n' +
        '- zmiana 1, pole amount: karta ma już kwotę\n' +
        '- zmiana 3: zmiana bez żadnego pola do zmiany',
    )
    expect(rejectionsNote('karta', [])).toBe('')
  })
})
