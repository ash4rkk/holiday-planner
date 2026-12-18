import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { changeApplied } from './change-fields'
import { applyCardChange, type CardChange, normalizeChanges } from './proposals'
import { addVariant, cardLines, createCard, readCards } from './trip-doc'

// Rozbudowane propose_changes: wszystko, co AI może zaproponować w istniejącej karcie, przez
// normalizację (z powodem odrzucenia) → zatwierdzenie → stan karty.

const trip = { startDate: '2027-07-14', endDate: '2027-07-20' }
const NOW = new Date('2027-05-01T10:00:00Z')

function setup(text: string, fields: Parameters<typeof createCard>[1] = { type: 'sight' }) {
  const doc = new Y.Doc()
  const id = createCard(doc, fields, NOW, text)
  return { doc, id }
}

/** Normalizacja jednej zmiany dla karty `id`. */
function propose(doc: Y.Doc, id: string, fields: Record<string, unknown>) {
  return normalizeChanges({ changes: [{ card_id: id, ...fields }] }, readCards(doc), trip, {
    now: NOW,
    lines: (cardId) => cardLines(doc, cardId),
  })
}

/** Zatwierdzenie: zastosuj i sprawdź, że karta ma już zmianę. */
function apply(doc: Y.Doc, change: CardChange | undefined) {
  if (!change) throw new Error('brak zmiany')
  expect(applyCardChange(doc, change)).toBe(true)
  const card = readCards(doc).find((c) => c.id === change.cardId)
  if (!card) throw new Error('brak karty')
  expect(changeApplied(change, card, cardLines(doc, card.id))).toBe(true)
  return card
}

const card = (doc: Y.Doc, id: string) => readCards(doc).find((c) => c.id === id)

describe('replace_amount', () => {
  it('podmienia wskazaną kwotę w treści, reszta linii zostaje', () => {
    const { doc, id } = setup('Rejs\nbilet /+20 EUR/os, port A')
    const { changes, rejected } = propose(doc, id, {
      replace_amount: {
        old: { value: 20, currency: 'EUR', per_person: true },
        new: { value: 25, currency: 'eur', per_person: true },
      },
    })
    expect(rejected).toEqual([])
    apply(doc, changes[0])
    expect(cardLines(doc, id)).toEqual(['Rejs', 'bilet /+25 EUR/os, port A'])
    expect(card(doc, id)?.amounts).toEqual([{ value: 25, currency: 'EUR', perPerson: true }])
  })

  it('stara kwota musi trafić dokładnie raz (na osobę ≠ za całość)', () => {
    const { doc, id } = setup('Rejs\n/+20 EUR /+20 EUR\n/+10 EUR/os')
    const twice = propose(doc, id, {
      replace_amount: { old: { value: 20, currency: 'EUR' }, new: { value: 30, currency: 'EUR' } },
    })
    expect(twice.changes).toEqual([])
    expect(twice.rejected).toContainEqual({
      index: 0,
      field: 'replace_amount',
      reason: 'stara kwota jest w karcie 2 razy — wskaż jedną',
    })
    const none = propose(doc, id, {
      replace_amount: { old: { value: 10, currency: 'EUR' }, new: { value: 12, currency: 'EUR' } },
    })
    expect(none.rejected).toContainEqual({
      index: 0,
      field: 'replace_amount',
      reason: expect.stringMatching(/^nie ma takiej kwoty w karcie \(10\s€\)$/),
    })
  })

  it('widełki w nowej kwocie', () => {
    const { doc, id } = setup('Termy\n/+11000 HUF')
    const { changes } = propose(doc, id, {
      replace_amount: {
        old: { value: 11000, currency: 'HUF' },
        new: { value: 12000, max: 14000, currency: 'HUF' },
      },
    })
    apply(doc, changes[0])
    expect(cardLines(doc, id)[1]).toBe('/+12000-14000 HUF')
  })

  it('karta z kwotą: zwykłe amount odrzucone z podpowiedzią', () => {
    const { doc, id } = setup('Bilety /+120')
    expect(propose(doc, id, { amount: 300 }).rejected).toContainEqual({
      index: 0,
      field: 'amount',
      reason: 'karta ma już kwotę — zmień ją polem replace_amount',
    })
  })
})

describe('title', () => {
  it('podmienia pierwszą niepustą linię; kwota z linii tytułu zostaje', () => {
    const { doc, id } = setup('Bilety /+120\nopis')
    const { changes } = propose(doc, id, { title: 'Muzeum Narodowe' })
    apply(doc, changes[0])
    expect(cardLines(doc, id)).toEqual(['Muzeum Narodowe /+120', 'opis'])
    expect(card(doc, id)?.amounts).toEqual([{ value: 120, currency: 'PLN' }])
  })

  it('tytuł ze składnią kwoty odrzucony', () => {
    const { doc, id } = setup('Muzeum')
    const { changes, rejected } = propose(doc, id, { title: 'Muzeum Narodowe /+20' })
    expect(changes[0]?.title).toBe('Muzeum Narodowe')
    expect(rejected).toContainEqual({
      index: 0,
      field: 'title',
      reason: 'kwota tylko w polu amount — składnię /+ usunięto z tekstu',
    })
  })
})

describe('replace_line', () => {
  it('podmienia linię dopasowaną słowo w słowo; pusty new ją usuwa', () => {
    const { doc, id } = setup('Hotel\nkod rezerwacji: ABC123\nśniadanie w cenie')
    const { changes, rejected } = propose(doc, id, {
      replace_line: [
        { old: ' kod rezerwacji: ABC123 ', new: 'kod rezerwacji: XYZ789' },
        { old: 'śniadanie w cenie', new: '' },
      ],
    })
    expect(rejected).toEqual([])
    apply(doc, changes[0])
    expect(cardLines(doc, id)).toEqual(['Hotel', 'kod rezerwacji: XYZ789'])
  })

  it('brak albo kilka trafień i linie z kwotą odrzucone, reszta zostaje', () => {
    const { doc, id } = setup('Hotel\nx\nx\nbilet /+20 EUR\nkod: A')
    const { changes, rejected } = propose(doc, id, {
      replace_line: [
        { old: 'x', new: 'y' },
        { old: 'nie ma', new: 'y' },
        { old: 'bilet /+20 EUR', new: 'bilet /+25 EUR' },
        { old: 'kod: A', new: 'kod: B /+5' },
        { old: 'kod: A', new: 'kod: B' },
      ],
    })
    expect(changes[0]?.replaceLines).toEqual([{ old: 'kod: A', new: 'kod: B' }])
    const amountLine = {
      index: 0,
      field: 'replace_line',
      reason: 'linia z kwotą /+ — kwotę zmienia tylko replace_amount',
    }
    expect(rejected).toEqual([
      { index: 0, field: 'replace_line', reason: 'linia „x” jest w karcie 2 razy — wskaż jedną' },
      { index: 0, field: 'replace_line', reason: 'nie ma takiej linii w karcie: „nie ma”' },
      amountLine,
      amountLine,
    ])
  })

  it('ponad 8 podmian w jednej zmianie: nadmiarowe odrzucone z powodem', () => {
    const text = Array.from({ length: 10 }, (_, i) => `linia ${i}`)
    const { doc, id } = setup(['Notatki', ...text].join('\n'))
    const { changes, rejected } = propose(doc, id, {
      replace_line: text.map((old) => ({ old, new: `${old}!` })),
    })
    expect(changes[0]?.replaceLines).toHaveLength(8)
    expect(rejected).toEqual([
      {
        index: 0,
        field: 'replace_line',
        reason: 'najwyżej 8 podmian linii naraz — „linia 8” pominięta',
      },
      {
        index: 0,
        field: 'replace_line',
        reason: 'najwyżej 8 podmian linii naraz — „linia 9” pominięta',
      },
    ])
  })
})

describe('end_date, end_time, destination', () => {
  it('koniec noclegu', () => {
    const { doc, id } = setup('Hotel', { type: 'stay', date: '2027-07-14', endDate: '2027-07-16' })
    const { changes } = propose(doc, id, { end_date: '2027-07-17' })
    expect(apply(doc, changes[0]).endDate).toBe('2027-07-17')
  })

  it('koniec przed początkiem albo bez dnia odrzucony', () => {
    const stay = setup('Hotel', { type: 'stay', date: '2027-07-14' })
    expect(propose(stay.doc, stay.id, { end_date: '2027-07-13' }).rejected).toEqual([
      { index: 0, field: 'end_date', reason: 'koniec przed początkiem karty (2027-07-14)' },
    ])
    const idea = setup('Hotel', { type: 'stay' })
    expect(propose(idea.doc, idea.id, { end_date: '2027-07-16' }).rejected).toEqual([
      { index: 0, field: 'end_date', reason: 'koniec bez dnia — karta jest pomysłem' },
    ])
  })

  it('koniec tylko dla noclegu i przejazdu (też po zmianie typu) i w datach wyjazdu', () => {
    const sight = setup('Muzeum', { type: 'sight', date: '2027-07-14' })
    expect(propose(sight.doc, sight.id, { end_date: '2027-07-15' }).rejected).toEqual([
      { index: 0, field: 'end_date', reason: 'koniec tylko dla noclegu i przejazdu' },
    ])
    expect(
      propose(sight.doc, sight.id, { type: 'stay', end_date: '2027-07-15' }).changes[0],
    ).toMatchObject({ type: 'stay', endDate: '2027-07-15' })
    const stay = setup('Hotel', { type: 'stay', date: '2027-07-18' })
    expect(propose(stay.doc, stay.id, { end_date: '2027-07-22' }).rejected).toEqual([
      { index: 0, field: 'end_date', reason: 'data poza wyjazdem (2027-07-14 – 2027-07-20)' },
    ])
  })

  it('przyjazd i cel transportu; przyjazd przed odjazdem = następny dzień', () => {
    const { doc, id } = setup('Pociąg', { type: 'transport', date: '2027-07-14', time: '22:30' })
    const { changes, rejected } = propose(doc, id, {
      end_time: '06:10',
      destination: 'Wien Hbf, Wiedeń',
    })
    expect(rejected).toEqual([])
    expect(changes[0]?.destinationName).toBe('Wien Hbf, Wiedeń')
    // Geokodowanie robi trasa czatu; tu cel przychodzi już jako miejsce.
    const after = apply(doc, { ...(changes[0] as CardChange), destination: { name: 'Wien Hbf' } })
    expect(after.endTime).toBe('06:10')
    expect(after.endDate).toBe('2027-07-15')
    expect(after.destination?.name).toBe('Wien Hbf')
  })

  it('przyjazd i cel tylko dla transportu z godziną odjazdu', () => {
    const sight = setup('Muzeum', { type: 'sight', date: '2027-07-14', time: '10:00' })
    expect(
      propose(sight.doc, sight.id, { end_time: '12:00', destination: 'Wiedeń' }).rejected,
    ).toEqual([
      { index: 0, field: 'end_time', reason: 'przyjazd tylko dla transportu' },
      { index: 0, field: 'destination', reason: 'cel tylko dla transportu' },
    ])
    const train = setup('Pociąg', { type: 'transport', date: '2027-07-14' })
    expect(propose(train.doc, train.id, { end_time: '12:00' }).rejected).toEqual([
      { index: 0, field: 'end_time', reason: 'przyjazd bez godziny odjazdu' },
    ])
  })

  it('nowa godzina odjazdu bez przyjazdu przesuwa przyjazd o tyle samo (też przez północ)', () => {
    const { doc, id } = setup('Pociąg', {
      type: 'transport',
      date: '2027-07-14',
      time: '10:00',
      endTime: '23:30',
    })
    const later = propose(doc, id, { time: '11:00' }).changes[0]
    expect(apply(doc, later)).toMatchObject({ endTime: '00:30', endDate: '2027-07-15' })
    const back = propose(doc, id, { time: '09:30' }).changes[0]
    const after = apply(doc, back)
    expect(after).toMatchObject({ time: '09:30', endTime: '23:00' })
    expect(after.endDate).toBeUndefined()
  })

  it('nowy przyjazd podany wprost nie jest przesuwany', () => {
    const { doc, id } = setup('Lot', {
      type: 'transport',
      date: '2027-07-14',
      time: '10:00',
      endTime: '12:00',
    })
    const { changes } = propose(doc, id, { time: '11:00', end_time: '13:30' })
    expect(apply(doc, changes[0]).endTime).toBe('13:30')
  })
})

describe('rezerwacja bez godzin otwarcia', () => {
  it('needs_booking, kasa, termin i uwaga → booking; potrzebny bilet = „do rezerwacji”', () => {
    const { doc, id } = setup('Lot do Lizbony', { type: 'transport', date: '2027-07-14' })
    const { changes, rejected } = propose(doc, id, {
      needs_booking: true,
      tickets_url: 'https://flytap.com/kup',
      booking_by: '2027-05-05',
      booking_note: 'bagaż osobno',
    })
    expect(rejected).toEqual([])
    const after = apply(doc, changes[0])
    expect(after.booking).toEqual({
      required: true,
      url: 'https://flytap.com/kup',
      by: '2027-05-05',
      note: 'bagaż osobno',
      checkedAt: NOW.toISOString(),
    })
    expect(after.status).toBe('missing')
    expect(after.opening).toBeUndefined()
  })

  it('sam link do kasy uzupełnia istniejącą rezerwację; bez niej trzeba needs_booking', () => {
    const { doc, id } = setup('Opera', {
      type: 'sight',
      status: 'booked',
      booking: { required: true, by: '2027-06-01', checkedAt: '2027-01-01T00:00:00Z' },
    })
    const after = apply(doc, propose(doc, id, { tickets_url: 'https://opera.hu' }).changes[0])
    expect(after.booking).toMatchObject({ required: true, url: 'https://opera.hu/' })
    expect(after.status).toBe('booked')
    const bare = setup('Muzeum')
    expect(propose(bare.doc, bare.id, { booking_by: '2027-06-01' }).rejected).toEqual([
      {
        index: 0,
        field: 'needs_booking',
        reason: 'rezerwacja wymaga needs_booking (true / false)',
      },
    ])
  })

  it('zły link i zła data terminu', () => {
    const { doc, id } = setup('Muzeum')
    expect(
      propose(doc, id, { needs_booking: true, tickets_url: 'javascript:x', booking_by: '5 maja' })
        .rejected,
    ).toEqual([
      { index: 0, field: 'tickets_url', reason: 'link tylko http(s)' },
      { index: 0, field: 'booking_by', reason: 'data w formacie RRRR-MM-DD' },
    ])
  })
})

describe('czyszczenie i przywracanie', () => {
  it('pusta godzina i czas 0 usuwają pola', () => {
    const { doc, id } = setup('Spacer', {
      type: 'sight',
      date: '2027-07-14',
      time: '10:00',
      durationMin: 90,
    })
    const { changes, rejected } = propose(doc, id, { time: '', duration_min: 0 })
    expect(rejected).toEqual([])
    expect(changes[0]).toMatchObject({ time: null, durationMin: null })
    const after = apply(doc, changes[0])
    expect(after.time).toBeUndefined()
    expect(after.durationMin).toBeUndefined()
  })

  it('czyszczenie pustego pola odrzucone', () => {
    const { doc, id } = setup('Spacer', { type: 'sight', date: '2027-07-14' })
    expect(propose(doc, id, { time: '', duration_min: 0 }).rejected).toEqual([
      { index: 0, field: 'duration_min', reason: 'karta nie ma czasu trwania' },
      { index: 0, field: 'time', reason: 'karta nie ma godziny' },
    ])
  })

  it('skip: false przywraca pominiętą; niepominiętej nie ma czego przywracać', () => {
    const { doc, id } = setup('Targ', { type: 'food', date: '2027-07-14', skipped: true })
    const { changes } = propose(doc, id, { skip: false })
    expect(changes[0]?.skip).toBe(false)
    expect(apply(doc, changes[0]).skipped).toBeFalsy()
    expect(propose(doc, id, { skip: false }).rejected).toEqual([
      { index: 0, field: 'skip', reason: 'karta nie jest pominięta' },
    ])
  })
})

describe('typ i przypięcie', () => {
  it('z transportu na inny typ znika przyjazd, koniec z przyjazdu i cel', () => {
    const { doc, id } = setup('Rejs', {
      type: 'transport',
      date: '2027-07-14',
      time: '22:00',
      endTime: '06:00',
      endDate: '2027-07-15',
      destination: { name: 'Sztokholm' },
    })
    const { changes } = propose(doc, id, { type: 'sight' })
    const after = apply(doc, changes[0])
    expect(after.type).toBe('sight')
    expect(after.endTime).toBeUndefined()
    expect(after.endDate).toBeUndefined()
    expect(after.destination).toBeUndefined()
    expect(after.time).toBe('22:00')
  })

  it('typ spoza listy odrzucony; przypięcie', () => {
    const { doc, id } = setup('Muzeum', { type: 'sight', date: '2027-07-14' })
    expect(propose(doc, id, { type: 'museum' }).rejected).toEqual([
      { index: 0, field: 'type', reason: 'typ tylko stay, sight, food, transport albo note' },
    ])
    const { changes } = propose(doc, id, { pinned: true })
    expect(apply(doc, changes[0]).pinned).toBe(true)
  })
})

describe('odrzucenia: wariant i pomysł', () => {
  it('wariant nie dostaje dnia', () => {
    const doc = new Y.Doc()
    const main = createCard(doc, { type: 'sight', date: '2027-07-14' }, NOW, 'Muzeum')
    const variant = createCard(doc, { type: 'sight' }, NOW, 'Park')
    addVariant(doc, variant, main, NOW)
    expect(propose(doc, variant, { date: '2027-07-15' }).rejected).toEqual([
      {
        index: 0,
        field: 'date',
        reason: 'wariant nie ma dnia — zmień kartę główną albo wybierz wariant w aplikacji',
      },
    ])
  })

  it('pomysł nie dostaje samej godziny; z dniem — tak', () => {
    const { doc, id } = setup('Park')
    expect(propose(doc, id, { time: '10:00' }).rejected).toEqual([
      { index: 0, field: 'time', reason: 'godzina bez dnia — pomysł nie ma godziny' },
    ])
    const { changes } = propose(doc, id, { date: '2027-07-15', time: '10:00' })
    expect(apply(doc, changes[0])).toMatchObject({ date: '2027-07-15', time: '10:00' })
  })

  it('żadna zmiana nie wrzuca do kosza', () => {
    const { doc, id } = setup('Park', { type: 'sight', date: '2027-07-14', time: '10:00' })
    const { changes } = propose(doc, id, {
      to_ideas: true,
      title: 'Ogród',
      replace_line: [{ old: 'Park', new: '' }],
      type: 'note',
      skip: true,
    })
    applyCardChange(doc, changes[0] as CardChange)
    expect(card(doc, id)?.deletedAt).toBeUndefined()
  })
})

describe('skutki zmiany liczone przy zastosowaniu', () => {
  it('zmiana typu na transport z przyjazdem zapisuje przyjazd', () => {
    const { doc, id } = setup('Rejs', { type: 'sight', date: '2027-07-14', time: '22:00' })
    const { changes, rejected } = propose(doc, id, { type: 'transport', end_time: '06:00' })
    expect(rejected).toEqual([])
    expect(apply(doc, changes[0])).toMatchObject({
      type: 'transport',
      endTime: '06:00',
      endDate: '2027-07-15',
    })
  })

  it('nowy przyjazd w kilkudniowym przejeździe zostawia dzień końca', () => {
    const { doc, id } = setup('Kolej transsyberyjska', {
      type: 'transport',
      date: '2027-07-14',
      time: '10:00',
      endTime: '08:00',
      endDate: '2027-07-17',
    })
    const { changes } = propose(doc, id, { end_time: '09:30' })
    expect(changes[0]?.before).toMatchObject({ endTime: '08:00', endDate: '2027-07-17' })
    expect(apply(doc, changes[0])).toMatchObject({ endTime: '09:30', endDate: '2027-07-17' })
  })

  it('usunięcie godziny odjazdu usuwa przyjazd i koniec z niego', () => {
    const { doc, id } = setup('Pociąg', {
      type: 'transport',
      date: '2027-07-14',
      time: '22:00',
      endTime: '06:00',
      endDate: '2027-07-15',
    })
    const { changes } = propose(doc, id, { time: '' })
    const after = apply(doc, changes[0])
    expect(after.time).toBeUndefined()
    expect(after.endTime).toBeUndefined()
    expect(after.endDate).toBeUndefined()
  })

  it('bilet niepotrzebny zdejmuje „do rezerwacji”', () => {
    const { doc, id } = setup('Park', { type: 'sight', status: 'missing' })
    const { changes } = propose(doc, id, { needs_booking: false })
    expect(changes[0]?.status).toBeNull()
    expect(apply(doc, changes[0]).status).toBeUndefined()
  })
})
