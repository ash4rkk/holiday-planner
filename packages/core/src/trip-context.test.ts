import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { attachFile } from './attachments'
import { tripContext } from './trip-context'
import { createCard, trashCard } from './trip-doc'

describe('tripContext', () => {
  it('dni, pola, kwoty, miejsca, pliki z identyfikatorami; bez kosza', () => {
    const doc = new Y.Doc()
    const flight = createCard(
      doc,
      {
        type: 'transport',
        date: '2027-07-14',
        time: '10:00',
        status: 'booked',
        location: { name: 'Lotnisko Chopina', lat: 52.1657, lng: 20.9671 },
      },
      new Date(),
      'Lot LO 319\nterminal A /+300',
    )
    attachFile(doc, {
      id: 'f1',
      cardId: flight,
      name: 'bilet.pdf',
      mime: 'application/pdf',
      size: 1,
      createdAt: '2027-01-01',
    })
    createCard(doc, { type: 'note' }, new Date(), 'Lista rzeczy\npaszport')
    const gone = createCard(doc, { type: 'food', date: '2027-07-15' }, new Date(), 'Usunięta')
    trashCard(doc, gone)

    const text = tripContext(
      doc,
      {
        title: 'Rzym',
        startDate: '2027-07-14',
        endDate: '2027-07-15',
        currencies: ['EUR'],
        timezone: 'Europe/Rome',
      },
      { EUR: 4.3 },
    )
    expect(text).toContain('# Wyjazd: Rzym (14–15 lipca 2027)')
    expect(text).toContain(
      'waluty: PLN, EUR (główna: EUR) · strefa czasowa: Europe/Rome · kursy NBP (ostatnie): 1 EUR = 4.3000 zł',
    )
    expect(text).toContain(`- [transport] **Lot LO 319** (card:${flight})`)
    expect(text).toMatch(
      /godz\. 10:00 · zarezerwowane · miejsce: Lotnisko Chopina \[52\.16570,20\.96710\] · kwoty: 300\sz/,
    )
    expect(text).toContain('  > terminal A /+300')
    expect(text).toContain('  plik: bilet.pdf (att:f1, PDF)')
    expect(text).toContain('## czw., 15 lipca (2027-07-15) · dzień 2\n\n(nic nie zaplanowano)')
    expect(text).toContain('## Pomysły (bez dnia')
    expect(text).not.toContain('Usunięta')
  })

  it('podróżni i każda kwota osobno, z „na osobę”', () => {
    const doc = new Y.Doc()
    createCard(
      doc,
      { type: 'sight' },
      new Date(),
      'Muzeum\nbilet /+20 EUR/os, audioprzewodnik /+5 EUR/os, parking /+10 EUR',
    )
    const text = tripContext(doc, { title: 'Rzym', currencies: ['EUR'], travelers: 3 })
    expect(text).toContain('podróżni: 3')
    expect(text.replace(/\u00a0/g, ' ')).toContain('kwoty: 20 € / os., 5 € / os., 10 €')
  })

  it('duży wyjazd: treść kart skrócona', () => {
    const doc = new Y.Doc()
    const long = Array.from({ length: 40 }, (_, i) => `linia ${i} ${'x'.repeat(80)}`).join('\n')
    for (let i = 0; i < 30; i++)
      createCard(doc, { type: 'note' }, new Date(), `Karta ${i}\n${long}`)
    const text = tripContext(doc, { title: 'Duży', currencies: [] })
    expect(text.length).toBeLessThanOrEqual(60_000)
    expect(text).toContain('> linia 2 ')
    expect(text).toContain('… (37 linii więcej)')
  })
})

describe('tripContext: pominięte i rezerwacje', () => {
  const trip = {
    title: 'Rzym',
    startDate: '2027-05-04',
    endDate: '2027-05-06',
    currencies: ['EUR'],
  }

  it('pominięta karta jest opisana jako pominięta', () => {
    const doc = new Y.Doc()
    createCard(doc, { type: 'sight', date: '2027-05-04', skipped: true }, new Date(), 'Koloseum')
    expect(tripContext(doc, trip)).toContain('pominięta (nie liczy się do sum ani planu)')
  })

  it('rezerwacja: potrzebna z terminem i kasą, niepotrzebna, sprawdzona dawno', () => {
    const doc = new Y.Doc()
    const now = new Date().toISOString()
    createCard(
      doc,
      {
        type: 'sight',
        date: '2027-05-04',
        booking: {
          required: true,
          url: 'https://www.coopculture.it/bilety?x=1',
          by: '2027-05-05',
          checkedAt: now,
        },
      },
      new Date(),
      'Koloseum',
    )
    createCard(
      doc,
      { type: 'sight', date: '2027-05-05', booking: { required: false, checkedAt: now } },
      new Date(),
      'Panteon',
    )
    createCard(
      doc,
      {
        type: 'food',
        date: '2027-05-06',
        booking: { required: true, checkedAt: '2020-01-01T00:00:00.000Z' },
      },
      new Date(),
      'Roscioli',
    )
    const text = tripContext(doc, trip)
    expect(text).toContain('bilety: potrzebne do 5 maja · kasa: coopculture.it')
    expect(text).toContain('bilety: niepotrzebne')
    expect(text).toContain('bilety: potrzebne (sprawdzone dawno — warto sprawdzić ponownie)')
  })
})
