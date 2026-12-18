import type Anthropic from '@anthropic-ai/sdk'
import {
  applyCardChange,
  bookingTodo,
  type CardChange,
  type CardSnapshot,
  cardLines,
  changeApplied,
  createCard,
  forAll,
  normalizeChanges,
  normalizePlaceChecks,
  normalizeProposals,
  openingProblem,
  openingSummary,
  proposalText,
  readCards,
  sumByCurrency,
} from '@planer/core'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { cardsResult, changesResult, placeChecksResult } from './tool-results'
import { PROPOSE_CARDS, PROPOSE_CHANGES, PROPOSE_PLACE_CHECK } from './tools'

// Cała ścieżka jednej tury czatu bez pytania API: wejście narzędzia takie, jakie przysyła model
// (ze wszystkimi polami wymaganymi przez schemat) → normalizacja → zatwierdzenie → stan karty.
// Zmiana schematu bez zmiany normalizacji przestaje tu przechodzić.

type Schema = { properties?: Record<string, { items?: { required?: string[] } }> }

/** Pola, które model musi przysłać w jednym elemencie listy narzędzia. */
function requiredItemFields(tool: Anthropic.Beta.BetaTool, list: string): string[] {
  return (tool.input_schema as Schema).properties?.[list]?.items?.required ?? []
}

/** Czy udawana odpowiedź modelu ma wszystkie pola, których żąda schemat narzędzia. */
function hasAllFields(tool: Anthropic.Beta.BetaTool, list: string, item: object): string[] {
  return requiredItemFields(tool, list).filter((key) => !(key in item))
}

const trip = { startDate: '2026-12-26', endDate: '2027-01-02' }

const full = (item: Record<string, unknown>, tool: Anthropic.Beta.BetaTool, list: string) =>
  Object.fromEntries([
    ...requiredItemFields(tool, list).map((key) => [key, null]),
    ...Object.entries(item),
  ])

describe('tura czatu: propozycja karty z widełkami', () => {
  const card = full(
    {
      type: 'sight',
      title: 'Parlament Węgierski',
      date: '2026-12-30',
      time: '15:30',
      duration_min: 60,
      place: 'Országház, Budapeszt',
      address: 'Kossuth Lajos tér 1-3, 1055 Budapeszt',
      amount: 3000,
      amount_max: 4000,
      currency: 'HUF',
      description: 'Neogotycki gmach parlamentu nad Dunajem.',
      notes: 'Wejście tylko z przewodnikiem, bilet na konkretną godzinę.',
      tickets_url: 'https://jegy.parlament.hu',
      needs_booking: true,
    },
    PROPOSE_CARDS,
    'cards',
  )

  it('model wysyła wszystkie wymagane pola', () => {
    expect(hasAllFields(PROPOSE_CARDS, 'cards', card)).toEqual([])
  })

  it('widełki wchodzą do treści karty i do sum', () => {
    const [proposal] = normalizeProposals({ cards: [card] }, trip).cards
    expect(proposal?.amount).toEqual({ value: 3000, currency: 'HUF', max: 4000 })
    const text = proposalText(proposal as never)
    expect(text).toContain('/+3000-4000 HUF')

    const doc = new Y.Doc()
    createCard(doc, { type: 'sight', date: '2026-12-30' }, new Date(), text)
    const saved = readCards(doc)[0]
    expect(saved?.amounts).toEqual([{ value: 3000, currency: 'HUF', max: 4000 }])
    expect(sumByCurrency(saved?.amounts ?? [])).toEqual([
      { currency: 'HUF', value: 3000, max: 4000 },
    ])
    // Link do biletów i status „do rezerwacji” nie zostają w kwotach ani w tytule.
    expect(saved?.title).toBe('Parlament Węgierski')
  })
})

describe('tura czatu: kwota na osobę', () => {
  it('oba narzędzia żądają pola per_person', () => {
    expect(requiredItemFields(PROPOSE_CARDS, 'cards')).toContain('per_person')
    expect(requiredItemFields(PROPOSE_CHANGES, 'changes')).toContain('per_person')
  })

  it('bilet z propose_cards na osobę trafia do treści jako /os i mnoży się przez podróżnych', () => {
    const card = full(
      {
        type: 'sight',
        title: 'Rejs po Dunaju',
        amount: 15,
        currency: 'EUR',
        per_person: true,
        description: 'Wieczorny rejs pod oświetlonym parlamentem.',
      },
      PROPOSE_CARDS,
      'cards',
    )
    expect(hasAllFields(PROPOSE_CARDS, 'cards', card)).toEqual([])
    const [proposal] = normalizeProposals({ cards: [card] }, trip).cards
    const text = proposalText(proposal as never)
    expect(text).toContain('/+15 EUR/os')

    const doc = new Y.Doc()
    createCard(doc, { type: 'sight' }, new Date(), text)
    const [saved] = readCards(doc)[0]?.amounts ?? []
    expect(saved).toEqual({ value: 15, currency: 'EUR', perPerson: true })
    expect(forAll(saved as never, 2)).toEqual({ value: 30, currency: 'EUR' })
  })

  it('nocleg z propose_cards bez per_person jest za całość', () => {
    const card = full(
      { type: 'stay', title: 'Apartament', amount: 900, currency: 'PLN', per_person: false },
      PROPOSE_CARDS,
      'cards',
    )
    const [proposal] = normalizeProposals({ cards: [card] }, trip).cards
    expect(proposal?.amount).toEqual({ value: 900, currency: 'PLN' })
  })

  it('propose_changes dopisuje kwotę na osobę do karty bez kwoty', () => {
    const doc = new Y.Doc()
    const id = createCard(
      doc,
      { type: 'food', date: '2026-12-29' },
      new Date(),
      'Kolacja w Mazel Tov',
    )
    const changes = normalizeChanges(
      {
        changes: [
          full(
            {
              card_id: id,
              reason: 'średni rachunek',
              amount: 8000,
              currency: 'HUF',
              per_person: true,
            },
            PROPOSE_CHANGES,
            'changes',
          ),
        ],
      },
      readCards(doc),
      trip,
    ).changes
    expect(changes[0]?.amount).toEqual({ value: 8000, currency: 'HUF', perPerson: true })
    applyCardChange(doc, changes[0] as CardChange, readCards(doc))
    expect(cardLines(doc, id).join('\n')).toContain('/+8000 HUF/os')
    expect(readCards(doc)[0]?.amounts).toEqual([{ value: 8000, currency: 'HUF', perPerson: true }])
  })
})

describe('tura czatu: sprawdzone miejsce (godziny i bilety)', () => {
  const doc = new Y.Doc()
  const id = createCard(
    doc,
    { type: 'sight', date: '2026-12-28', time: '11:00', durationMin: 90 },
    new Date(),
    'Węgierskie Muzeum Narodowe',
  )
  const input = {
    cards: [
      {
        card_id: `card:${id}`,
        needs_booking: true,
        tickets_url: 'https://mnm.hu/bilety',
        booking_by: '',
        booking_note: 'bilet na konkretną godzinę',
        week: [
          '',
          '10:00-18:00',
          '10:00-18:00',
          '10:00-18:00',
          '10:00-18:00',
          '10:00-18:00',
          '10:00-18:00',
        ],
        exceptions: [{ date: '2026-12-31', hours: '10:00-14:00' }],
        note: 'ostatnie wejście 45 min przed zamknięciem',
        source: 'https://mnm.hu',
      },
    ],
  }

  it('model wysyła wszystkie wymagane pola', () => {
    expect(hasAllFields(PROPOSE_PLACE_CHECK, 'cards', input.cards[0] as object)).toEqual([])
  })

  it('zapisane godziny włączają etykietę, a bilet ustawia „do rezerwacji”', () => {
    const changes = normalizePlaceChecks(input, readCards(doc)).changes
    expect(changes).toHaveLength(1)
    // Bilet potrzebny, a karta nie jest zarezerwowana → status w tej samej zmianie.
    expect(changes[0]?.status).toBe('missing')
    expect(applyCardChange(doc, changes[0] as CardChange, readCards(doc))).toBe(true)

    const card = readCards(doc)[0]
    expect(openingSummary(card?.opening as never)).toBe(
      'pon zamknięte · wt–nd 10:00–18:00 · 2026-12-31: 10:00–14:00',
    )
    // Karta stoi w poniedziałek — aplikacja mówi to sama, bez pytania AI.
    expect(openingProblem(card as CardSnapshot)).toEqual({
      kind: 'closed',
      label: 'zamknięte w poniedziałek',
    })
    expect(card?.booking).toMatchObject({
      required: true,
      url: 'https://mnm.hu/bilety',
      note: 'bilet na konkretną godzinę',
    })
    expect(bookingTodo(card as CardSnapshot, '2026-12-01')).toEqual({
      label: 'do rezerwacji',
      late: false,
    })
  })

  it('po przeniesieniu na wtorek etykieta znika, a na 31 grudnia po 14:00 wraca', () => {
    const card = readCards(doc)[0] as CardSnapshot
    expect(openingProblem({ ...card, date: '2026-12-29' })).toBeUndefined()
    expect(openingProblem({ ...card, date: '2026-12-31', time: '15:00' })?.kind).toBe('late')
  })
})

describe('tura czatu: odchudzanie dnia', () => {
  it('„nie zdążycie” zdejmuje kartę z dnia, a pominięcie ją przekreśla', () => {
    const doc = new Y.Doc()
    const a = createCard(
      doc,
      { type: 'sight', date: '2026-12-29', time: '16:30' },
      new Date(),
      'Lodowisko',
    )
    const b = createCard(
      doc,
      { type: 'food', date: '2026-12-29', time: '20:00' },
      new Date(),
      'Szimpla Kert',
    )
    const changes = normalizeChanges(
      {
        changes: [
          full(
            { card_id: a, reason: 'dzień jest przepełniony', to_ideas: true },
            PROPOSE_CHANGES,
            'changes',
          ),
          full(
            { card_id: b, reason: 'zamknięte w sylwestra', skip: true },
            PROPOSE_CHANGES,
            'changes',
          ),
        ],
      },
      readCards(doc),
      trip,
    ).changes
    expect(changes).toHaveLength(2)
    for (const change of changes) applyCardChange(doc, change, readCards(doc))
    const byId = new Map(readCards(doc).map((c) => [c.id, c]))
    expect(byId.get(a)?.date).toBeUndefined()
    expect(byId.get(b)?.skipped).toBe(true)
    expect(byId.get(b)?.date).toBe('2026-12-29')
  })

  it('model, który przysyła same null-e, nie tworzy pustych zmian', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight', date: '2026-12-29' }, new Date(), 'Cytadela')
    const changes = normalizeChanges(
      { changes: [full({ card_id: id, reason: 'bez zmian' }, PROPOSE_CHANGES, 'changes')] },
      readCards(doc),
      trip,
    ).changes
    expect(changes).toEqual([])
  })
})

describe('tura czatu: odrzucenia wracają do modelu', () => {
  it('wynik propose_changes wymienia odrzucone pola z powodem', () => {
    const doc = new Y.Doc()
    const id = createCard(
      doc,
      { type: 'sight', date: '2026-12-29' },
      new Date(),
      'Termy Széchenyi\nbilet /+11000 HUF',
    )
    const { changes, rejected } = normalizeChanges(
      {
        changes: [
          full(
            { card_id: id, reason: 'podrożało', amount: 12000, currency: 'HUF' },
            PROPOSE_CHANGES,
            'changes',
          ),
          full({ card_id: id, reason: 'wcześniej', time: '9:30' }, PROPOSE_CHANGES, 'changes'),
          full({ card_id: 'nie-ma', reason: 'x', time: '10:00' }, PROPOSE_CHANGES, 'changes'),
        ],
      },
      readCards(doc),
      trip,
    )
    expect(changes).toEqual([])
    const result = changesResult(changes.length, rejected)
    expect(result).toContain('Pokazano zmian: 0')
    expect(result).toContain('- zmiana 1, pole amount: karta ma już kwotę')
    expect(result).toContain('- zmiana 2, pole time: godzina w formacie HH:MM')
    expect(result).toContain('- zmiana 3, pole card_id: nie ma takiej karty')
  })

  it('wynik propose_cards i propose_place_check też mówi o odrzuceniach; bez nich — sama liczba', () => {
    const { cards, rejected } = normalizeProposals(
      {
        cards: [
          full({ type: 'sight', title: 'Cytadela', date: '2027-03-01' }, PROPOSE_CARDS, 'cards'),
        ],
      },
      trip,
    )
    expect(cardsResult(cards.length, rejected)).toContain(
      '- karta 1, pole date: data poza wyjazdem (2026-12-26 – 2027-01-02) — karta będzie pomysłem bez dnia',
    )
    const checks = normalizePlaceChecks({ cards: [{ card_id: 'nie-ma' }] }, [])
    expect(placeChecksResult(checks.changes.length, checks.rejected)).toContain(
      '- miejsce 1, pole card_id: nie ma takiej karty',
    )
    expect(changesResult(2, [])).not.toContain('Odrzucone')
  })
})

describe('tura czatu: podmiana kwoty i linii', () => {
  it('„bilet podrożał do 25 EUR” i „kod rezerwacji XYZ789” zmieniają tylko wskazane miejsca', () => {
    const doc = new Y.Doc()
    const id = createCard(
      doc,
      { type: 'sight', date: '2026-12-29', time: '10:00' },
      new Date(),
      'Rejs po Dunaju\nbilet /+20 EUR/os\nkod rezerwacji: ABC123',
    )
    const item = full(
      {
        card_id: `card:${id}`,
        reason: 'nowa cena i kod',
        replace_amount: {
          old: { value: 20, max: null, currency: 'EUR', per_person: true },
          new: { value: 25, max: null, currency: 'EUR', per_person: true },
        },
        replace_line: [{ old: 'kod rezerwacji: ABC123', new: 'kod rezerwacji: XYZ789' }],
        title: 'Rejs wieczorny po Dunaju',
      },
      PROPOSE_CHANGES,
      'changes',
    )
    expect(hasAllFields(PROPOSE_CHANGES, 'changes', item)).toEqual([])
    const { changes, rejected } = normalizeChanges({ changes: [item] }, readCards(doc), trip, {
      lines: (cardId) => cardLines(doc, cardId),
    })
    expect(rejected).toEqual([])
    expect(changesResult(changes.length, rejected)).not.toContain('Odrzucone')
    for (const change of changes) applyCardChange(doc, change, readCards(doc))
    expect(cardLines(doc, id)).toEqual([
      'Rejs wieczorny po Dunaju',
      'bilet /+25 EUR/os',
      'kod rezerwacji: XYZ789',
    ])
    const card = readCards(doc)[0] as CardSnapshot
    expect(card.amounts).toEqual([{ value: 25, currency: 'EUR', perPerson: true }])
    expect(changeApplied(changes[0] as CardChange, card, cardLines(doc, id))).toBe(true)
  })

  it('schemat propose_changes ma nowe pola', () => {
    const items = (
      PROPOSE_CHANGES.input_schema as {
        properties: { changes: { items: { properties: object } } }
      }
    ).properties.changes.items
    for (const key of [
      'replace_amount',
      'title',
      'replace_line',
      'end_date',
      'end_time',
      'destination',
      'needs_booking',
      'tickets_url',
      'booking_by',
      'booking_note',
      'type',
      'pinned',
    ])
      expect(Object.keys(items.properties)).toContain(key)
  })
})
