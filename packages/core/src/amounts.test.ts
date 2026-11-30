import { describe, expect, it } from 'vitest'
import {
  formatAmount,
  parseAmounts,
  spendingByDay,
  sumByCurrency,
  totals,
  withoutAmounts,
} from './amounts'

describe('parseAmounts', () => {
  it.each([
    ['bilet /+300', [{ value: 300, currency: 'PLN' }]],
    [
      '/+50EUR i /+20 chf',
      [
        { value: 50, currency: 'EUR' },
        { value: 20, currency: 'CHF' },
      ],
    ],
    [
      '/+50€ /+12,50 zł /+9.99$',
      [
        { value: 50, currency: 'EUR' },
        { value: 12.5, currency: 'PLN' },
        { value: 9.99, currency: 'USD' },
      ],
    ],
    ['/+300 obiad w trattorii', [{ value: 300, currency: 'PLN' }]],
    ['/+40 eur.', [{ value: 40, currency: 'EUR' }]],
    ['/+0 i +50 i 50zł', []],
    ['/+1200,5 PLN', [{ value: 1200.5, currency: 'PLN' }]],
    ['3 noce /+900Hotel', [{ value: 900, currency: 'PLN' }]],
    [
      '/+300obiad /+30Muzea',
      [
        { value: 300, currency: 'PLN' },
        { value: 30, currency: 'PLN' },
      ],
    ],
  ])('%s', (text, expected) => expect(parseAmounts(text)).toEqual(expected))
})

describe('sumy', () => {
  it('suma per waluta', () => {
    expect(sumByCurrency(parseAmounts('/+10 /+0,1eur /+5 /+0,2eur'))).toEqual([
      { currency: 'PLN', value: 15 },
      { currency: 'EUR', value: 0.3 },
    ])
  })

  it('PLN i waluta główna po kursie z daty karty; przyszłość i brak daty po dzisiejszym', () => {
    const rates: Record<string, number> = {
      'EUR|2027-07-10': 4.3,
      'EUR|2027-07-20': 4.5,
      'CHF|2027-07-20': 5,
    }
    const rate = (c: string, d: string) => rates[`${c}|${d}`]
    const t = totals(
      [
        { amounts: [{ value: 100, currency: 'EUR' }], date: '2027-07-10' }, // 430
        { amounts: [{ value: 10, currency: 'EUR' }], date: '2027-08-01' }, // przyszłość → 4.5 = 45
        { amounts: [{ value: 25, currency: 'PLN' }] },
        { amounts: [{ value: 2, currency: 'CHF' }] }, // 10
        { amounts: [{ value: 7, currency: 'XYZ' }] },
        { amounts: [{ value: 999, currency: 'PLN' }], deletedAt: 'x' },
      ],
      rate,
      '2027-07-20',
      'EUR',
    )
    expect(t).toEqual({
      pln: 510,
      main: { currency: 'EUR', value: 113.33 },
      unconverted: [{ currency: 'XYZ', value: 7 }],
    })
  })

  it('format po polsku (twarda spacja przed walutą)', () => {
    const plain = (s: string) => s.replace(/\u00a0/g, ' ')
    expect(plain(formatAmount({ value: 300, currency: 'PLN' }))).toBe('300 zł')
    expect(plain(formatAmount({ value: 12.5, currency: 'EUR' }))).toBe('12,50 €')
  })
})

describe('withoutAmounts', () => {
  it('usuwa składnię kwot i zostawia resztę zdania', () => {
    expect(withoutAmounts('Bilety online. /+30 EUR')).toBe('Bilety online.')
    expect(withoutAmounts('obiad /+12,50 chf na rynku')).toBe('obiad na rynku')
    expect(withoutAmounts('/+45 EUR')).toBe('')
  })
})

describe('spendingByDay', () => {
  it('suma w PLN na dzień, bez kart usuniętych i bez daty', () => {
    const rate = (c: string) => (c === 'EUR' ? 4 : undefined)
    const days = spendingByDay(
      [
        { amounts: [{ value: 10, currency: 'EUR' }], date: '2027-07-01' },
        { amounts: [{ value: 5, currency: 'PLN' }], date: '2027-07-01' },
        { amounts: [{ value: 100, currency: 'PLN' }], date: '2027-07-02', deletedAt: 'x' },
        { amounts: [{ value: 50, currency: 'PLN' }] },
      ],
      rate,
      '2027-07-05',
      ['2027-07-01', '2027-07-02'],
    )
    expect(days).toEqual([45, 0])
  })
})

describe('trzyliterowe słowa po kwocie (BUGS.md #25)', () => {
  it('„dla”, „nad”, „sos” to nie waluty: kwota w PLN, słowo zostaje w tekście', () => {
    expect(parseAmounts('/+120 dla dwojga')).toEqual([{ value: 120, currency: 'PLN' }])
    expect(parseAmounts('kolacja /+80 nad morzem')).toEqual([{ value: 80, currency: 'PLN' }])
    expect(parseAmounts('/+15 sos')).toEqual([{ value: 15, currency: 'PLN' }])
    expect(withoutAmounts('/+120 dla dwojga')).toBe('dla dwojga')
  })

  it('kody walut dalej działają: popularne małymi literami, każdy kod ISO wielkimi', () => {
    expect(parseAmounts('/+50eur /+20 chf /+9 NAD')).toEqual([
      { value: 50, currency: 'EUR' },
      { value: 20, currency: 'CHF' },
      { value: 9, currency: 'NAD' },
    ])
    expect(withoutAmounts('bilet /+50 EUR')).toBe('bilet')
  })
})

describe('kwoty z separatorem tysięcy (BUGS.md #26)', () => {
  it('„1 200 zł”, „1.200”, „1 200,50 EUR” to pełne kwoty, nie 1', () => {
    expect(parseAmounts('/+1 200 zł')).toEqual([{ value: 1200, currency: 'PLN' }])
    expect(parseAmounts('/+1.200')).toEqual([{ value: 1200, currency: 'PLN' }])
    expect(parseAmounts('/+1 200,50 EUR')).toEqual([{ value: 1200.5, currency: 'EUR' }])
    expect(parseAmounts('/+12 345 678')).toEqual([{ value: 12345678, currency: 'PLN' }])
    expect(withoutAmounts('hotel /+1 200 zł')).toBe('hotel')
  })

  it('zwykłe kwoty bez zmian: grosze, przecinek, kropka dziesiętna', () => {
    expect(parseAmounts('/+12,50 /+1.20 /+300')).toEqual([
      { value: 12.5, currency: 'PLN' },
      { value: 1.2, currency: 'PLN' },
      { value: 300, currency: 'PLN' },
    ])
  })
})

describe('widełki', () => {
  it.each([
    ['/+3000-4000 HUF', [{ value: 3000, currency: 'HUF', max: 4000 }]],
    ['/+3 000 – 4 000 Ft', [{ value: 3000, currency: 'HUF', max: 4000 }]],
    ['wstęp /+12,50-15 €', [{ value: 12.5, currency: 'EUR', max: 15 }]],
    ['/+80-120 za dwoje', [{ value: 80, currency: 'PLN', max: 120 }]],
    // Odwrócone widełki czytamy od mniejszej granicy.
    ['/+4000-3000 HUF', [{ value: 3000, currency: 'HUF', max: 4000 }]],
    // Równe granice to zwykła kwota, nie widełki.
    ['/+50-50 EUR', [{ value: 50, currency: 'EUR' }]],
    // Druga liczba to nie widełki, gdy nie ma kreski.
    [
      '/+300 i /+400',
      [
        { value: 300, currency: 'PLN' },
        { value: 400, currency: 'PLN' },
      ],
    ],
  ])('%s', (text, expected) => expect(parseAmounts(text)).toEqual(expected))

  it('usuwanie składni obejmuje całe widełki', () => {
    expect(withoutAmounts('bilet /+3000-4000 HUF przy wejściu')).toBe('bilet przy wejściu')
    expect(withoutAmounts('/+80-120 za dwoje')).toBe('za dwoje')
  })

  it('suma sumuje granicę do granicy', () => {
    expect(sumByCurrency(parseAmounts('/+10-20 /+5 /+3-4eur'))).toEqual([
      { currency: 'PLN', value: 15, max: 25 },
      { currency: 'EUR', value: 3, max: 4 },
    ])
    // Bez widełek suma nie dostaje górnej granicy.
    expect(sumByCurrency(parseAmounts('/+10 /+5'))).toEqual([{ currency: 'PLN', value: 15 }])
  })

  it('sumy wyjazdu: dolna i górna granica po kursie', () => {
    const rate = (c: string) => (c === 'EUR' ? 4 : undefined)
    const t = totals(
      [
        { amounts: [{ value: 10, currency: 'EUR', max: 20 }] },
        { amounts: [{ value: 5, currency: 'PLN' }] },
      ],
      rate,
      '2027-07-01',
      'EUR',
    )
    expect(t).toEqual({
      pln: 45,
      plnMax: 85,
      main: { currency: 'EUR', value: 11.25, max: 21.25 },
      unconverted: [],
    })
  })

  it('format: waluta raz, przy górnej granicy', () => {
    const plain = (s: string) => s.replace(/ /g, ' ')
    expect(plain(formatAmount({ value: 3000, currency: 'HUF', max: 4000 }))).toBe('3000–4000 HUF')
    expect(plain(formatAmount({ value: 12.5, currency: 'EUR', max: 15 }))).toBe('12,50–15 €')
    // Górna granica niższa od dolnej jest ignorowana.
    expect(plain(formatAmount({ value: 50, currency: 'PLN', max: 40 }))).toBe('50 zł')
  })

  it('wykres wydatków bierze środek widełek', () => {
    const rate = () => undefined
    expect(
      spendingByDay(
        [{ amounts: [{ value: 100, currency: 'PLN', max: 200 }], date: '2027-07-01' }],
        rate,
        '2027-07-01',
        ['2027-07-01'],
      ),
    ).toEqual([150])
  })
})
