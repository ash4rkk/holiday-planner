import { describe, expect, it } from 'vitest'
import { addDays, dateRange, formatDateSpan, isIsoDate, isIsoTime, todayIn } from './dates'

describe('dates', () => {
  it('liczy dni przez przełom miesiąca i zmianę czasu', () => {
    expect(addDays('2027-03-27', 2)).toBe('2027-03-29')
    expect(dateRange('2027-07-30', '2027-08-02')).toEqual([
      '2027-07-30',
      '2027-07-31',
      '2027-08-01',
      '2027-08-02',
    ])
    expect(dateRange('2027-08-02', '2027-07-30')).toEqual([])
  })

  it('waliduje datę i godzinę', () => {
    expect(isIsoDate('2027-07-14')).toBe(true)
    expect(isIsoDate('2027-13-01')).toBe(false)
    expect(isIsoTime('23:59')).toBe(true)
    expect(isIsoTime('24:00')).toBe(false)
  })

  it('formatuje zakres dat', () => {
    expect(formatDateSpan('2027-07-14', '2027-07-21')).toBe('14–21 lipca 2027')
    expect(formatDateSpan(null, null)).toBe('bez dat')
  })
})

describe('isIsoDate — dni spoza miesiąca (BUGS.md #1)', () => {
  it('odrzuca 30 lutego, 31 kwietnia i 29 lutego w roku zwykłym', () => {
    expect(isIsoDate('2027-02-30')).toBe(false)
    expect(isIsoDate('2027-04-31')).toBe(false)
    expect(isIsoDate('2027-02-29')).toBe(false)
    expect(isIsoDate('2027-00-10')).toBe(false)
  })

  it('przyjmuje 29 lutego w roku przestępnym i ostatnie dni miesięcy', () => {
    expect(isIsoDate('2028-02-29')).toBe(true)
    expect(isIsoDate('2027-04-30')).toBe(true)
    expect(isIsoDate('2027-12-31')).toBe(true)
  })
})

describe('todayIn', () => {
  it('liczy dzień w podanej strefie, nie w strefie serwera', () => {
    // 23:30 UTC 31 grudnia = 0:30 1 stycznia w Warszawie.
    const now = new Date('2026-12-31T23:30:00Z')
    expect(todayIn('Europe/Warsaw', now)).toBe('2027-01-01')
    expect(todayIn('UTC', now)).toBe('2026-12-31')
    expect(todayIn('America/New_York', now)).toBe('2026-12-31')
  })
  it('nieznana strefa nie wywraca liczenia', () => {
    expect(todayIn('Nie/Ma', new Date('2026-06-01T12:00:00Z'))).toBe('2026-06-01')
  })
})
