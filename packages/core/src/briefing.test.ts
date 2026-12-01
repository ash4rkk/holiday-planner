import { describe, expect, it } from 'vitest'
import type { AttachmentMeta } from './attachments'
import {
  cardSkies,
  cardsInRain,
  composeBriefing,
  isSnowCode,
  isStormCode,
  rainSpans,
} from './briefing'
import type { CardSnapshot } from './cards'

const card = (p: Partial<CardSnapshot>) => ({ title: '', type: 'note', ...p }) as CardSnapshot
const date = '2027-07-15'

describe('wieczorne podsumowanie', () => {
  it('pierwsza karta z godziną wyjścia, bilety, rezerwacje i deszcz', () => {
    const b = composeBriefing({
      date,
      cards: [
        card({ id: 'k', date, time: '15:00', title: 'Koloseum', status: 'missing' }),
        card({ id: 'p', date, time: '09:10', title: 'Pociąg do Neapolu' }),
        card({ id: 'x', date, time: '08:00', title: 'w koszu', deletedAt: '2027-07-01' }),
      ],
      attachments: [{ id: 'f', cardId: 'p' } as AttachmentMeta],
      leaveBy: '08:35',
      forecast: { max: 27.6, min: 18.2, rain: 70, rainHours: ['14', '15', '19'] },
    })
    expect(b?.title).toBe('jutro · czw., 15 lipca')
    expect(b?.body.split('\n')).toEqual([
      '09:10 Pociąg do Neapolu · wyjdź o 08:35',
      'w planie 2 karty',
      'bilety w 1 karcie',
      'do rezerwacji: Koloseum',
      '28°/18° · deszcz 14–16, 19–20',
    ])
  })

  it('bez kart na jutro nic nie wysyła', () => {
    expect(
      composeBriefing({ date, cards: [card({ date: '2027-07-16' })], attachments: [] }),
    ).toBeNull()
  })

  it('przedziały godzin deszczu', () => {
    expect(rainSpans(['09', '10', '11', '20'])).toBe('9–12, 20–21')
    expect(rainSpans([])).toBe('')
  })
})

describe('karty w deszczu', () => {
  it('czas trwania zahacza o godzinę deszczu; bez godziny i z innego dnia — nie', () => {
    const cards = [
      card({ id: 'rano', date, time: '09:00', durationMin: 90 }),
      card({ id: 'park', date, time: '13:30', durationMin: 60 }),
      card({ id: 'kolacja', date, time: '20:00' }),
      card({ id: 'bez-godziny', date }),
      card({ id: 'jutro', date: '2027-07-16', time: '14:00' }),
    ]
    expect(cardsInRain(cards, date, ['14', '15']).map((c) => c.id)).toEqual(['park'])
    expect(cardsInRain(cards, date, ['10', '20']).map((c) => c.id)).toEqual(['rano', 'kolacja'])
    expect(cardsInRain(cards, date, [])).toEqual([])
  })
})

describe('niebo nad kartami', () => {
  const date = '2027-07-14'
  const at = (id: string, time: string, durationMin?: number) =>
    ({ id, type: 'sight', date, time, durationMin }) as CardSnapshot
  const hours = [
    { hour: 10, wet: false, storm: false, snow: false },
    { hour: 11, wet: true, storm: false, snow: false },
    { hour: 15, wet: true, storm: true, snow: false },
    { hour: 18, wet: true, storm: false, snow: true },
  ]

  it('deszcz w godzinach karty, burza wygrywa, sucha karta bez nieba', () => {
    const skies = cardSkies(
      [at('muzeum', '10:30', 60), at('park', '14:00', 120), at('kawa', '09:00', 30)],
      date,
      hours,
    )
    expect(Object.fromEntries(skies)).toEqual({ muzeum: 'rain', park: 'storm' })
  })

  it('bez czasu trwania liczy godzinę; inny dzień i pominięte bez nieba', () => {
    const skipped = { ...at('x', '11:00'), skipped: true }
    const other = { ...at('y', '11:00'), date: '2027-07-15' }
    expect(Object.fromEntries(cardSkies([at('z', '11:10'), skipped, other], date, hours))).toEqual({
      z: 'rain',
    })
  })

  it('śnieg wygrywa z deszczem, burza ze śniegiem', () => {
    // Godzina ze śniegiem jest też „mokra”, więc bez kolejności karta dostałaby deszcz.
    const both = { hour: 20, wet: true, storm: true, snow: true }
    expect(Object.fromEntries(cardSkies([at('łaźnie', '18:10', 30)], date, hours))).toEqual({
      łaźnie: 'snow',
    })
    expect(
      Object.fromEntries(cardSkies([at('targ', '20:00', 30)], date, [...hours, both])),
    ).toEqual({ targ: 'storm' })
  })

  it('kody burzy i śniegu WMO', () => {
    expect([95, 96, 99].every(isStormCode)).toBe(true)
    expect([61, 80, 94].some(isStormCode)).toBe(false)
    expect([71, 73, 75, 77, 85, 86].every(isSnowCode)).toBe(true)
    expect([61, 66, 80, 95].some(isSnowCode)).toBe(false)
  })
})

describe('niebo i deszcz przy złym czasie trwania (BUGS.md #17)', () => {
  it('Infinity i ogromny czas trwania nie zawieszają pętli po godzinach', () => {
    const card = (id: string, durationMin: number) =>
      ({
        id,
        type: 'sight',
        date: '2027-07-14',
        time: '10:00',
        durationMin,
        title: id,
        preview: '',
        amounts: [],
        attachmentIds: [],
        pinned: false,
        x: 0,
        y: 0,
        w: 260,
        h: 160,
        createdAt: '',
        updatedAt: '',
      }) as CardSnapshot
    const cards = [card('a', Number.POSITIVE_INFINITY), card('b', 1e12)]
    const hours = [{ hour: 23, wet: true, storm: false, snow: false }]
    // Infinity to śmieć → domyślna godzina (10–11); 1e12 kończy się o północy, więc łapie 23:00.
    expect(cardSkies(cards, '2027-07-14', hours).get('a')).toBeUndefined()
    expect(cardSkies(cards, '2027-07-14', hours).get('b')).toBe('rain')
    expect(cardsInRain(cards, '2027-07-14', ['23']).map((c) => c.id)).toEqual(['b'])
  })
})
