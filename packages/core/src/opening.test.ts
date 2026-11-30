import { describe, expect, it } from 'vitest'
import {
  openingLine,
  openingProblem,
  openingStale,
  openingSummary,
  parseOpening,
  parseSpans,
  spansOn,
  weekdayIndex,
} from './opening'

const week = (...days: string[]) =>
  parseOpening({ week: days, exceptions: [], note: '', source: '' })

describe('parseSpans', () => {
  it.each([
    ['10:00-18:00', [{ from: '10:00', to: '18:00' }]],
    [
      '10:00 – 13:00, 14:00-18:00',
      [
        { from: '10:00', to: '13:00' },
        { from: '14:00', to: '18:00' },
      ],
    ],
    ['9:00-20:00', [{ from: '09:00', to: '20:00' }]],
    ['24h', [{ from: '00:00', to: '23:59' }]],
    ['', []],
    ['zamknięte', []],
    ['bzdura', []],
  ])('%s', (text, expected) => expect(parseSpans(text)).toEqual(expected))
})

describe('parseOpening', () => {
  it('uzupełnia tydzień do 7 dni i bierze wyjątki na daty', () => {
    const o = parseOpening(
      {
        week: ['', '10:00-18:00'],
        exceptions: [
          { date: '2026-12-25', hours: '' },
          { date: 'nie-data', hours: '10:00-12:00' },
        ],
        note: 'ostatnie wejście 45 min przed zamknięciem',
        source: 'https://example.org',
      },
      new Date('2026-11-30T12:00:00Z'),
    )
    expect(o?.week).toHaveLength(7)
    expect(o?.dates).toEqual({ '2026-12-25': [] })
    expect(o?.source).toBe('https://example.org')
    expect(o?.checkedAt).toBe('2026-11-30T12:00:00.000Z')
  })

  it('nic sensownego = brak godzin', () => {
    expect(parseOpening({ week: ['', '', '', '', '', '', ''], exceptions: [] })).toBeUndefined()
    expect(parseOpening(null)).toBeUndefined()
  })

  it('odrzuca źródło, które nie jest adresem http', () => {
    expect(week('10:00-18:00')?.source).toBeUndefined()
    expect(
      parseOpening({ week: ['10:00-18:00'], source: 'javascript:alert(1)' })?.source,
    ).toBeUndefined()
  })
})

describe('weekdayIndex i spansOn', () => {
  it('poniedziałek to 0', () => {
    expect(weekdayIndex('2026-12-28')).toBe(0) // poniedziałek
    expect(weekdayIndex('2027-01-03')).toBe(6) // niedziela
  })

  it('wyjątek na datę wygrywa z dniem tygodnia', () => {
    const o = parseOpening({
      week: ['10:00-18:00', '10:00-18:00', '10:00-18:00', '10:00-18:00', '10:00-18:00', '', ''],
      exceptions: [{ date: '2026-12-28', hours: '' }],
    })
    expect(spansOn(o as never, '2026-12-28')).toEqual([])
    expect(spansOn(o as never, '2026-12-29')).toEqual([{ from: '10:00', to: '18:00' }])
  })
})

describe('openingProblem', () => {
  // Poniedziałek zamknięty, wt–nd 10:00–18:00.
  const museum = parseOpening({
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
  })
  const card = (date: string, time: string, durationMin?: number) => ({
    date,
    time,
    durationMin,
    opening: museum,
  })

  it('zamknięte w tym dniu tygodnia', () => {
    expect(openingProblem(card('2026-12-28', '11:00'))).toEqual({
      kind: 'closed',
      label: 'zamknięte w poniedziałek',
    })
  })

  it('za wcześnie i za późno', () => {
    expect(openingProblem(card('2026-12-29', '08:00'))?.kind).toBe('early')
    expect(openingProblem(card('2026-12-29', '08:00'))?.label).toBe('otwierają o 10:00')
    expect(openingProblem(card('2026-12-29', '19:00'))).toEqual({
      kind: 'late',
      label: 'zamykają o 18:00',
    })
  })

  it('wejście na chwilę przed zamknięciem', () => {
    expect(openingProblem(card('2026-12-29', '17:00', 120))).toEqual({
      kind: 'tight',
      label: 'zamykają o 18:00',
    })
    // 20 minut zapasu jeszcze nie przeszkadza.
    expect(openingProblem(card('2026-12-29', '16:00', 135))).toBeUndefined()
  })

  it('wyjątek na datę (sylwester do 14:00)', () => {
    expect(openingProblem(card('2026-12-31', '15:00'))?.kind).toBe('late')
    expect(openingProblem(card('2026-12-31', '11:00'))).toBeUndefined()
  })

  it('przerwa w ciągu dnia', () => {
    const lunch = parseOpening({ week: ['10:00-13:00,14:00-18:00'], exceptions: [] })
    expect(openingProblem({ date: '2026-12-28', time: '13:30', opening: lunch })).toEqual({
      kind: 'closed',
      label: 'przerwa w tych godzinach',
    })
  })

  it('bez dnia, godziny albo sprawdzonych godzin nie ma czego sprawdzać', () => {
    expect(openingProblem({ date: '2026-12-29', time: undefined, opening: museum })).toBeUndefined()
    expect(openingProblem({ date: undefined, time: '11:00', opening: museum })).toBeUndefined()
    expect(openingProblem({ date: '2026-12-29', time: '11:00' })).toBeUndefined()
  })
})

describe('openingSummary', () => {
  it('skleja dni o tych samych godzinach', () => {
    const o = parseOpening({
      week: [
        '10:00-18:00',
        '10:00-18:00',
        '10:00-18:00',
        '10:00-18:00',
        '10:00-18:00',
        '10:00-14:00',
        '',
      ],
      exceptions: [{ date: '2026-12-25', hours: '' }],
    })
    expect(openingSummary(o as never)).toBe(
      'pon–pt 10:00–18:00 · sob 10:00–14:00 · nd zamknięte · 2026-12-25: zamknięte',
    )
  })
})

describe('openingStale', () => {
  const opening = parseOpening(
    { week: ['10:00-18:00'], exceptions: [] },
    new Date('2026-06-01T10:00:00Z'),
  )

  it('świeże godziny nie są stare, po pół roku są', () => {
    expect(openingStale(opening as never, new Date('2026-11-01T10:00:00Z'))).toBe(false)
    expect(openingStale(opening as never, new Date('2027-01-01T10:00:00Z'))).toBe(true)
  })

  it('zepsuta data sprawdzenia = traktujemy jak stare', () => {
    expect(openingStale({ week: [], checkedAt: 'kiedyś' })).toBe(true)
  })
})

describe('openingLine', () => {
  const opening = parseOpening({
    week: ['', '10:00-18:00', '10:00-18:00', '10:00-18:00', '10:00-18:00', '10:00-14:00', ''],
    exceptions: [],
  })

  it('karta z dniem: godziny tego dnia', () => {
    expect(openingLine({ date: '2026-12-29', time: '11:00', opening })).toBe('otwarte 10:00–18:00')
  })

  it('karta w zamknięty dzień: ostrzeżenie z godzinami, gdy są', () => {
    expect(openingLine({ date: '2026-12-28', time: '11:00', opening })).toBe(
      '● zamknięte w poniedziałek',
    )
    expect(openingLine({ date: '2026-12-29', time: '19:00', opening })).toBe(
      '● zamykają o 18:00 (otwarte 10:00–18:00)',
    )
  })

  it('karta bez dnia: cały tydzień; bez godzin: nic', () => {
    expect(openingLine({ opening })).toContain('godziny: pon zamknięte')
    expect(openingLine({ date: '2026-12-29', time: '11:00' })).toBeUndefined()
  })
})
