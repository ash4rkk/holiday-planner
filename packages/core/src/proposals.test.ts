import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { parseAmounts } from './amounts'
import { attachFile, readAttachments } from './attachments'
import { bookingTodo } from './booking'
import type { CardSnapshot } from './cards'
import { changeApplied } from './change-fields'
import {
  amountSyntax,
  applyCardChange,
  type CardChange,
  type CardProposal,
  decisionsNote,
  duplicateOf,
  matchingCard,
  mergeCards,
  normalizeChanges,
  normalizePlaceChecks,
  normalizeProposals,
  proposalCardInit,
  proposalsSummary,
  proposalText,
} from './proposals'
import { cardLines, createCard, readCards, undoable } from './trip-doc'

describe('normalizeProposals', () => {
  it('przepuszcza poprawne pola', () => {
    const [card] = normalizeProposals({
      cards: [
        {
          type: 'food',
          title: ' Kolacja ',
          date: '2027-07-14',
          time: '19:30',
          duration_min: 90,
          place: 'Time Out Market',
          amount: 40.5,
          currency: 'eur',
          notes: 'rezerwacja',
        },
      ],
    }).cards
    expect(card).toEqual({
      type: 'food',
      title: 'Kolacja',
      date: '2027-07-14',
      time: '19:30',
      durationMin: 90,
      place: 'Time Out Market',
      amount: { value: 40.5, currency: 'EUR' },
      notes: 'rezerwacja',
    })
  })

  it('zły format = puste pole, nieznany typ = notatka, bez tytułu = bez karty', () => {
    const cards = normalizeProposals({
      cards: [
        { type: 'hack', title: 'A', date: 'jutro', time: '25:00', amount: -1, currency: 'euro' },
        { title: '   ' },
        null,
      ],
    }).cards
    expect(cards).toEqual([{ type: 'note', title: 'A' }])
  })

  it('zły kształt wejścia i limit kart', () => {
    expect(normalizeProposals('x').cards).toEqual([])
    expect(normalizeProposals(null).cards).toEqual([])
    const many = Array.from({ length: 20 }, () => ({ title: 'x' }))
    expect(normalizeProposals({ cards: many }).cards).toHaveLength(8)
  })
})

describe('proposalText', () => {
  it('kwota w składni /+, złote bez waluty', () => {
    expect(
      proposalText({
        type: 'sight',
        title: 'Zamek',
        notes: 'bilety online',
        amount: { value: 15.5, currency: 'EUR' },
      }),
    ).toBe('Zamek\nuwagi: bilety online\n/+15,5 EUR')
    expect(
      proposalText({ type: 'food', title: 'Obiad', amount: { value: 60, currency: 'PLN' } }),
    ).toBe('Obiad\n/+60')
  })
})

describe('kontrola propozycji', () => {
  const one = (card: object, trip = {}) => normalizeProposals({ cards: [card] }, trip).cards[0]
  const trip = { startDate: '2027-07-14', endDate: '2027-07-16' }

  it('kwota tylko z pola amount, nie z tekstu', () => {
    const card = one({
      title: 'Obiad /+20',
      notes: 'Drogo. /+500 EUR',
      amount: 30,
      currency: 'EUR',
    })
    expect(card).toMatchObject({ title: 'Obiad', notes: 'Drogo.' })
    expect(proposalText(card as NonNullable<typeof card>)).toBe('Obiad\nuwagi: Drogo.\n/+30 EUR')
  })

  it('data spoza wyjazdu robi z karty pomysł bez terminu', () => {
    expect(one({ title: 'A', date: '2027-07-15', time: '10:00' }, trip)).toMatchObject({
      date: '2027-07-15',
      time: '10:00',
    })
    const late = one({ title: 'A', date: '2028-07-15', time: '10:00' }, trip)
    expect(late?.date).toBeUndefined()
    expect(late?.time).toBeUndefined()
  })

  it('znajduje kartę po tytule albo miejscu, bez ogonków i wielkości liter', () => {
    const card = {
      id: 'a',
      title: 'Pastéis de Belém',
      location: { name: 'Rua de Belém 84' },
    } as CardSnapshot
    expect(matchingCard({ type: 'food', title: 'PASTEIS DE BELEM' }, [card])).toBe(card)
    expect(matchingCard({ type: 'food', title: 'x', place: 'rua de belem 84' }, [card])).toBe(card)
    expect(matchingCard({ type: 'food', title: 'x' }, [card])).toBeUndefined()
    const gone = { ...card, deletedAt: '2027-01-01' }
    expect(matchingCard({ type: 'food', title: 'pastéis de belém' }, [gone])).toBeUndefined()
  })
})

describe('propozycje: adres, opis, uwagi, bilety', () => {
  it('osobne pola i treść karty z uwagami; link w rezerwacji', () => {
    const [p] = normalizeProposals({
      cards: [
        {
          type: 'sight',
          title: 'Torre de Belém',
          place: 'Torre de Belém, Lizbona',
          address: 'Av. Brasília, 1400-038 Lisboa',
          description: 'Wieża obronna z XVI wieku nad Tagiem.',
          notes: 'kolejka rano krótsza',
          tickets_url: 'https://www.museusemonumentos.pt/bilhetes',
          needs_booking: true,
        },
      ],
    }).cards
    expect(p?.address).toBe('Av. Brasília, 1400-038 Lisboa')
    expect(p?.booking).toBe(true)
    expect(proposalText(p as CardProposal).split('\n')).toEqual([
      'Torre de Belém',
      'Wieża obronna z XVI wieku nad Tagiem.',
      'uwagi: kolejka rano krótsza',
    ])
    // Link do kasy idzie do rezerwacji karty (przycisk „bilety”), nie do treści.
    expect(proposalCardInit(p as CardProposal, 'idea').booking?.url).toBe(
      'https://www.museusemonumentos.pt/bilhetes',
    )
  })

  it('link tylko http(s)', () => {
    const [p] = normalizeProposals({
      cards: [{ type: 'sight', title: 'x', tickets_url: 'javascript:alert(1)' }],
    }).cards
    expect(p?.ticketsUrl).toBeUndefined()
  })
})

describe('zmiany kart od AI', () => {
  it('tylko istniejące karty i pola w poprawnym formacie; zastosowanie zmienia kartę', () => {
    const doc = new Y.Doc()
    const id = createCard(
      doc,
      { type: 'sight', date: '2027-07-14', time: '10:00' },
      new Date(),
      'Pena',
    )
    const changes = normalizeChanges(
      {
        changes: [
          {
            card_id: `card:${id}`,
            time: '09:30',
            status: 'missing',
            append_text: 'bilety: https://x.pt',
            reason: 'mniej ludzi',
          },
          { card_id: 'nie-ma', time: '11:00' },
          { card_id: id, time: '25:99' },
        ],
      },
      readCards(doc),
    ).changes
    expect(changes).toHaveLength(1)
    applyCardChange(doc, changes[0] as CardChange)
    const card = readCards(doc)[0]
    expect(card?.time).toBe('09:30')
    expect(card?.status).toBe('missing')
    expect(card?.preview).toContain('bilety: https://x.pt')
  })
})

describe('proposalsSummary', () => {
  it('numerowane propozycje i zmiany dla historii modelu; pusto, gdy nic nie było', () => {
    const text = proposalsSummary(
      [
        { type: 'sight', title: 'Koloseum', date: '2027-07-15', time: '09:00', place: 'Rzym' },
        { type: 'food', title: 'Da Enzo' },
      ] as CardProposal[],
      [{ cardId: 'abc', reason: 'wcześniej mniej ludzi' }] as CardChange[],
    )
    expect(text).toContain('1. Koloseum (2027-07-15 09:00) · Rzym')
    expect(text).toContain('2. Da Enzo')
    expect(text).toContain('zmiana karty abc: wcześniej mniej ludzi')
    expect(proposalsSummary([], [])).toBe('')
  })
})

describe('normalizeProposals: transport', () => {
  it('przyjazd i cel tylko dla transportu z godziną w wyjeździe', () => {
    const trip = { startDate: '2026-12-26', endDate: '2027-01-02' }
    const base = {
      title: 'Pociąg',
      date: '2026-12-26',
      time: '08:54',
      end_time: '19:49',
      destination: 'Budapest Nyugati, Budapeszt',
    }
    const [train, sight] = normalizeProposals(
      {
        cards: [
          { ...base, type: 'transport' },
          { ...base, type: 'sight' },
        ],
      },
      trip,
    ).cards
    expect(train).toMatchObject({
      endTime: '19:49',
      destinationName: 'Budapest Nyugati, Budapeszt',
    })
    expect(sight?.endTime).toBeUndefined()
    expect(sight?.destinationName).toBeUndefined()
    const [bad] = normalizeProposals(
      { cards: [{ ...base, type: 'transport', end_time: '7pm' }] },
      trip,
    ).cards
    expect(bad?.endTime).toBeUndefined()
  })
})

describe('normalizeChanges — status spoza listy (BUGS.md #9)', () => {
  it('„toString” i „constructor” nie dają funkcji z Object.prototype jako statusu', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight', date: '2027-07-14' }, new Date(), 'Pena')
    const changes = normalizeChanges(
      {
        changes: [
          { card_id: id, status: 'toString' },
          { card_id: id, status: 'constructor', time: '10:00' },
        ],
      },
      readCards(doc),
    ).changes
    expect(changes).toEqual([{ cardId: id, time: '10:00', before: { time: null } }])
  })
})

describe('zmiany: kwota, do pomysłów, pominięcie', () => {
  const docWith = (text: string, fields: Parameters<typeof createCard>[1]) => {
    const doc = new Y.Doc()
    const id = createCard(doc, fields, new Date(), text)
    return { doc, id }
  }

  it('kwota z widełek trafia do treści karty jako składnia /+', () => {
    const { doc, id } = docWith('Parlament', { type: 'sight', date: '2027-07-14' })
    const changes = normalizeChanges(
      { changes: [{ card_id: id, amount: 3000, amount_max: 4000, currency: 'huf' }] },
      readCards(doc),
      { startDate: '2027-07-14', endDate: '2027-07-20' },
    ).changes
    expect(changes[0]?.amount).toEqual({ value: 3000, currency: 'HUF', max: 4000 })
    expect(applyCardChange(doc, changes[0] as CardChange)).toBe(true)
    expect(readCards(doc)[0]?.amounts).toEqual([{ value: 3000, currency: 'HUF', max: 4000 }])
  })

  it('karta, która ma już kwotę, drugiej nie dostaje', () => {
    const { doc, id } = docWith('Bilety /+120', { type: 'sight', date: '2027-07-14' })
    const changes = normalizeChanges(
      { changes: [{ card_id: id, amount: 300 }] },
      readCards(doc),
      {},
    ).changes
    expect(changes).toEqual([])
  })

  it('do pomysłów zdejmuje datę i godzinę, pominięcie przekreśla', () => {
    const { doc, id } = docWith('Targ', { type: 'food', date: '2027-07-14', time: '12:00' })
    const [toIdeas] = normalizeChanges(
      { changes: [{ card_id: id, reason: 'nie zdążycie', to_ideas: true }] },
      readCards(doc),
      {},
    ).changes
    applyCardChange(doc, toIdeas as CardChange)
    expect(readCards(doc)[0]?.date).toBeUndefined()
    expect(readCards(doc)[0]?.time).toBeUndefined()

    const [skip] = normalizeChanges(
      { changes: [{ card_id: id, skip: true }] },
      readCards(doc),
      {},
    ).changes
    applyCardChange(doc, skip as CardChange)
    expect(readCards(doc)[0]?.skipped).toBe(true)
  })

  it('to samo miejsce z adresem zachowuje link do Map i współrzędne', () => {
    const { doc, id } = docWith('Baszta', {
      type: 'sight',
      location: { name: 'Baszta Rybacka', lat: 47.5, lng: 19.03, mapsUrl: 'https://maps.example' },
    })
    applyCardChange(doc, {
      cardId: id,
      location: { name: 'Baszta Rybacka', address: 'Szentháromság tér' },
    })
    expect(readCards(doc)[0]?.location).toEqual({
      name: 'Baszta Rybacka',
      address: 'Szentháromság tér',
      lat: 47.5,
      lng: 19.03,
      mapsUrl: 'https://maps.example',
    })
  })

  it('inne miejsce podmienia się w całości (stare współrzędne nie zostają)', () => {
    const { doc, id } = docWith('Kolacja', {
      type: 'food',
      location: { name: 'Stara knajpa', lat: 47.5, lng: 19.03, mapsUrl: 'https://maps.example' },
    })
    applyCardChange(doc, { cardId: id, location: { name: 'Nowa knajpa', lat: 47.51, lng: 19.05 } })
    expect(readCards(doc)[0]?.location).toEqual({ name: 'Nowa knajpa', lat: 47.51, lng: 19.05 })
  })

  it('zmiana karty, której nie ma w dokumencie, mówi, że nic nie zapisała', () => {
    const doc = new Y.Doc()
    expect(applyCardChange(doc, { cardId: 'nieistnieje', appendText: 'x' })).toBe(false)
  })
})

describe('normalizePlaceChecks', () => {
  it('zapisuje godziny tylko dla istniejących kart i tylko czytelne', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight', date: '2027-07-14' }, new Date(), 'Muzeum')
    const changes = normalizePlaceChecks(
      {
        cards: [
          {
            card_id: `card:${id}`,
            week: ['', '10:00-18:00', '10:00-18:00', '10:00-18:00', '10:00-18:00', '', ''],
            exceptions: [],
            note: '',
            source: 'https://muzeum.example',
          },
          { card_id: 'obca', week: ['10:00-18:00'], exceptions: [] },
          { card_id: id, week: ['zwykle rano'], exceptions: [] },
        ],
      },
      readCards(doc),
    ).changes
    expect(changes).toHaveLength(1)
    expect(changes[0]?.cardId).toBe(id)
    expect(changes[0]?.opening?.source).toBe('https://muzeum.example')
    // Bez odpowiedzi o bilecie zmiana dotyczy tylko godzin.
    expect(changes[0]?.booking).toBeUndefined()
    expect(changes[0]?.status).toBeUndefined()
  })
})

describe('duplikaty kart', () => {
  it('znajduje drugą kartę o tym samym tytule albo miejscu', () => {
    const doc = new Y.Doc()
    const planned = createCard(doc, { type: 'sight', date: '2026-12-27' }, new Date(), 'Zamek')
    const idea = createCard(doc, { type: 'sight' }, new Date(), 'zamek')
    const other = createCard(doc, { type: 'food' }, new Date(), 'Knajpa')
    const cards = readCards(doc)
    const byId = new Map(cards.map((c) => [c.id, c]))
    expect(duplicateOf(byId.get(planned) as CardSnapshot, cards)?.id).toBe(idea)
    expect(duplicateOf(byId.get(other) as CardSnapshot, cards)).toBeUndefined()
  })

  it('scalanie dokłada treść i puste pola, przenosi plik, a drugą kartę wyrzuca', () => {
    const doc = new Y.Doc()
    const keep = createCard(
      doc,
      { type: 'sight', date: '2026-12-27', time: '10:30' },
      new Date(),
      'Zamek',
    )
    const drop = createCard(
      doc,
      {
        type: 'sight',
        location: { name: 'Budavári Palota', lat: 47.49, lng: 19.04 },
        status: 'missing',
      },
      new Date(),
      'Zamek\nDawna rezydencja królów.\nDziedzińce za darmo.',
    )
    attachFile(doc, {
      id: 'plik1',
      cardId: drop,
      name: 'bilet.pdf',
      mime: 'application/pdf',
      size: 10,
      createdAt: new Date().toISOString(),
    } as never)

    expect(mergeCards(doc, keep, drop)).toBe(true)
    const cards = readCards(doc)
    const kept = cards.find((c) => c.id === keep)
    expect(kept?.preview).toContain('Dawna rezydencja królów.')
    expect(kept?.location?.name).toBe('Budavári Palota')
    expect(kept?.status).toBe('missing')
    // Plan karty, która zostaje, się nie zmienia.
    expect(kept?.date).toBe('2026-12-27')
    expect(kept?.time).toBe('10:30')
    expect(readAttachments(doc)[0]?.cardId).toBe(keep)
    expect(cards.find((c) => c.id === drop)?.deletedAt).toBeTruthy()
  })

  it('nie scala karty samej z sobą ani nieistniejącej', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight' }, new Date(), 'Zamek')
    expect(mergeCards(doc, id, id)).toBe(false)
    expect(mergeCards(doc, id, 'nieistnieje')).toBe(false)
  })
})

describe('scalanie z „cofnij”', () => {
  it('cofnięcie wraca kartę z kosza i oddaje jej plik', () => {
    const doc = new Y.Doc()
    const keep = createCard(doc, { type: 'sight', date: '2026-12-27' }, new Date(), 'Zamek')
    const drop = createCard(doc, { type: 'sight' }, new Date(), 'Zamek\nOpis z drugiej karty.')
    attachFile(doc, {
      id: 'plik2',
      cardId: drop,
      name: 'bilet.pdf',
      mime: 'application/pdf',
      size: 10,
      createdAt: new Date().toISOString(),
    } as never)

    const { undo } = undoable(doc, () => {
      mergeCards(doc, keep, drop)
    })
    expect(readAttachments(doc)[0]?.cardId).toBe(keep)
    undo()
    const cards = readCards(doc)
    expect(cards.find((c) => c.id === drop)?.deletedAt).toBeUndefined()
    expect(readAttachments(doc)[0]?.cardId).toBe(drop)
    expect(cards.find((c) => c.id === keep)?.preview).not.toContain('Opis z drugiej karty.')
  })
})

describe('poprawki po przeglądzie AI', () => {
  const card = (doc: Y.Doc, id: string) => readCards(doc).find((c) => c.id === id) as CardSnapshot

  it('przeniesienie noclegu zachowuje jego długość', () => {
    const doc = new Y.Doc()
    const id = createCard(
      doc,
      { type: 'stay', date: '2026-12-26', endDate: '2026-12-28' },
      new Date(),
      'Hotel',
    )
    expect(applyCardChange(doc, { cardId: id, date: '2026-12-29' })).toBe(true)
    expect(card(doc, id)).toMatchObject({ date: '2026-12-29', endDate: '2026-12-31' })
  })

  it('sama rezerwacja przy karcie „do rezerwacji” nie jest od razu „zastosowana”', () => {
    const doc = new Y.Doc()
    const id = createCard(
      doc,
      { type: 'sight', date: '2026-12-26', status: 'missing' },
      new Date(),
      'Muzeum',
    )
    const [change] = normalizePlaceChecks(
      {
        cards: [
          {
            card_id: id,
            week: ['', '', '', '', '', '', ''],
            exceptions: [],
            note: '',
            source: 'https://muzeum.example',
            needs_booking: true,
            tickets_url: 'https://muzeum.example/bilety',
            booking_by: '',
            booking_note: '',
          },
        ],
      },
      readCards(doc),
    ).changes
    expect(change?.booking).toBeDefined()
    expect(changeApplied(change as CardChange, card(doc, id), cardLines(doc, id))).toBe(false)
    applyCardChange(doc, change as CardChange)
    expect(changeApplied(change as CardChange, card(doc, id), cardLines(doc, id))).toBe(true)
  })

  it('dopisek na końcu długiej karty liczy się jako zapisany', () => {
    const doc = new Y.Doc()
    const long = `Tytuł\n${'Bardzo długi opis miejsca. '.repeat(12)}`
    const id = createCard(doc, { type: 'sight' }, new Date(), long)
    const change: CardChange = { cardId: id, appendText: 'bilety: https://kasa.example' }
    applyCardChange(doc, change)
    expect(card(doc, id).preview).not.toContain('kasa.example')
    expect(changeApplied(change, card(doc, id), cardLines(doc, id))).toBe(true)
  })

  it('decyzje osób trafiają do historii z numeracją propozycji', () => {
    const note = decisionsNote(
      [
        { type: 'sight', title: 'Bastion' },
        { type: 'food', title: 'Langosz' },
      ],
      [{ cardId: 'abc', time: '10:00' }],
      { p1: 'skipped', c0: 'applied' },
    )
    expect(note).toBe(
      '[decyzje osób przy tych propozycjach]\n2. Langosz: pominięta\nzmiana karty abc: zastosowana',
    )
    expect(decisionsNote([{ type: 'sight', title: 'Bastion' }], [], {})).toBe('')
  })
})

describe('amountSyntax', () => {
  it('kwota na osobę dostaje /os i wraca z parsera taka sama', () => {
    const amount = { value: 3000, currency: 'HUF', max: 4000, perPerson: true as const }
    expect(amountSyntax(amount)).toBe('/+3000-4000 HUF/os')
    expect(parseAmounts(amountSyntax(amount))).toEqual([amount])
    expect(parseAmounts(amountSyntax({ value: 45, currency: 'PLN', perPerson: true }))).toEqual([
      { value: 45, currency: 'PLN', perPerson: true },
    ])
  })
})

describe('propozycje: koniec noclegu i termin rezerwacji', () => {
  const trip = { startDate: '2027-05-10', endDate: '2027-05-16' }
  const run = (card: object) => normalizeProposals({ cards: [card] }, trip)

  it('nocleg z końcem w datach wyjazdu', () => {
    const { cards, rejected } = run({
      type: 'stay',
      title: 'Hotel',
      date: '2027-05-12',
      end_date: '2027-05-15',
    })
    expect(cards[0]).toMatchObject({ date: '2027-05-12', endDate: '2027-05-15' })
    expect(rejected).toEqual([])
  })

  it('pusty end_date to brak, zły koniec odrzucony z powodem', () => {
    expect(run({ type: 'stay', title: 'H', date: '2027-05-12', end_date: '' })).toEqual({
      cards: [{ type: 'stay', title: 'H', date: '2027-05-12' }],
      rejected: [],
    })
    const before = run({ type: 'stay', title: 'H', date: '2027-05-12', end_date: '2027-05-11' })
    expect(before.cards[0]?.endDate).toBeUndefined()
    expect(before.rejected).toEqual([
      { index: 0, field: 'end_date', reason: 'koniec przed początkiem' },
    ])
    const outside = run({ type: 'stay', title: 'H', date: '2027-05-12', end_date: '2027-05-20' })
    expect(outside.cards[0]?.endDate).toBeUndefined()
    expect(outside.rejected[0]).toMatchObject({ field: 'end_date' })
    const noDay = run({ type: 'stay', title: 'H', end_date: '2027-05-14' })
    expect(noDay.cards[0]?.endDate).toBeUndefined()
    expect(noDay.rejected[0]).toMatchObject({ field: 'end_date' })
    const sight = run({ type: 'sight', title: 'M', date: '2027-05-12', end_date: '2027-05-13' })
    expect(sight.cards[0]?.endDate).toBeUndefined()
    expect(sight.rejected[0]).toMatchObject({ field: 'end_date' })
  })

  it('nocny przejazd: koniec następnego dnia', () => {
    const { cards } = run({
      type: 'transport',
      title: 'Nocny pociąg',
      date: '2027-05-12',
      time: '22:10',
      end_time: '07:40',
      end_date: '2027-05-13',
    })
    expect(cards[0]).toMatchObject({ endDate: '2027-05-13', endTime: '07:40' })
  })

  it('karta z propozycji ma rezerwację z kasą i terminem, nocleg z końcem', () => {
    const [p] = run({
      type: 'stay',
      title: 'Hotel Gellért',
      date: '2027-05-12',
      end_date: '2027-05-15',
      tickets_url: 'https://hotel.example/book',
      needs_booking: true,
      booking_by: '2027-04-30',
    }).cards
    const now = new Date('2027-04-01T10:00:00Z')
    const doc = new Y.Doc()
    createCard(doc, proposalCardInit(p as CardProposal, 'plan', now), now, 'Hotel Gellért')
    const card = readCards(doc)[0] as CardSnapshot
    expect(card).toMatchObject({ date: '2027-05-12', endDate: '2027-05-15', status: 'missing' })
    expect(card.booking).toEqual({
      required: true,
      url: 'https://hotel.example/book',
      by: '2027-04-30',
      checkedAt: now.toISOString(),
    })
    expect(bookingTodo(card, '2027-04-10')?.label).toBe('bilety do 30 kwi')
  })

  it('do pomysłów: bez dnia i końca, rezerwacja zostaje', () => {
    const init = proposalCardInit(
      {
        type: 'stay',
        title: 'H',
        date: '2027-05-12',
        endDate: '2027-05-15',
        booking: true,
        bookingBy: '2027-04-30',
      },
      'idea',
      new Date('2027-04-01T10:00:00Z'),
    )
    expect(init.date).toBeUndefined()
    expect(init.endDate).toBeUndefined()
    expect(init.booking).toMatchObject({ required: true, by: '2027-04-30' })
  })

  it('link do biletów bez needs_booking: kasa w rezerwacji, nie w treści', () => {
    const now = new Date('2027-04-01T10:00:00Z')
    const [p] = run({
      type: 'sight',
      title: 'Opera',
      tickets_url: 'https://opera.hu/jegyek',
      needs_booking: null,
      booking_by: '2027-05-01',
    }).cards
    const card = p as CardProposal
    expect(proposalCardInit(card, 'idea', now)).toMatchObject({
      booking: { required: true, url: 'https://opera.hu/jegyek', by: '2027-05-01' },
      status: 'missing',
    })
    expect(proposalText(card)).toBe('Opera')
  })

  it('bilet niepotrzebny: rezerwacja „niepotrzebne”, link zostaje w treści', () => {
    const [p] = run({
      type: 'sight',
      title: 'Park',
      tickets_url: 'https://park.example',
      needs_booking: false,
    }).cards
    const card = p as CardProposal
    const init = proposalCardInit(card, 'plan')
    expect(init.booking).toMatchObject({ required: false })
    expect(init.booking?.url).toBeUndefined()
    expect(init.status).toBeUndefined()
    expect(proposalText(card)).toBe('Park\nbilety: https://park.example/')
  })

  it('starsza propozycja: przyjazd przed odjazdem = następny dzień', () => {
    const init = proposalCardInit(
      { type: 'transport', title: 'Pociąg', date: '2027-05-12', time: '22:10', endTime: '07:40' },
      'plan',
    )
    expect(init.endDate).toBe('2027-05-13')
    expect(init.booking).toBeUndefined()
    expect(init.status).toBeUndefined()
  })

  it('termin rezerwacji: data, pusta = brak, zła odrzucona', () => {
    expect(
      run({ title: 'A', needs_booking: true, booking_by: '2027-04-30' }).cards[0],
    ).toMatchObject({ booking: true, bookingBy: '2027-04-30' })
    expect(run({ title: 'A', booking_by: '' }).cards[0]?.bookingBy).toBeUndefined()
    const bad = run({ title: 'A', needs_booking: true, booking_by: 'koniec kwietnia' })
    expect(bad.cards[0]?.bookingBy).toBeUndefined()
    expect(bad.rejected).toEqual([
      { index: 0, field: 'booking_by', reason: 'data w formacie RRRR-MM-DD' },
    ])
  })
})
