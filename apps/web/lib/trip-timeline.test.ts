import { describe, expect, it } from 'vitest'
import { buildTimeline } from './trip-timeline'

const trip = (id: string, startDate: string | null, endDate: string | null = startDate) => ({
  id,
  startDate,
  endDate,
})
const leave = (id: string, startDate: string, endDate: string, person: string | null = null) => ({
  id,
  startDate,
  endDate,
  person,
  approved: true,
})

describe('buildTimeline', () => {
  const today = '2026-12-10'

  it('trwający, nadchodzący i urlop bez wyjazdu po kolei, z podpisami miesięcy', () => {
    const out = buildTimeline(
      [trip('bud', '2026-12-26', '2027-01-02'), trip('liz', '2026-12-08', '2026-12-12')],
      [leave('l1', '2027-02-05', '2027-02-09')],
      today,
    )
    expect(out.map((e) => (e.kind === 'trip' ? e.trip.id : e.period.id))).toEqual([
      'liz',
      'bud',
      'l1',
    ])
    expect(out[0]).toMatchObject({ current: true, month: 'gru' })
    expect(out[1]).toMatchObject({ current: false, countdown: 16 })
    expect(out[1]?.month).toBeUndefined()
    expect(out[2]).toMatchObject({ kind: 'leave', countdown: 57, month: 'lut 2027' })
  })

  it('urlop w czasie wyjazdu jest przy wyjeździe, nie osobno', () => {
    const out = buildTimeline(
      [trip('bud', '2026-12-26', '2027-01-02')],
      [leave('l1', '2026-12-28', '2026-12-31', 'Arek')],
      today,
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ kind: 'trip', leave: [{ id: 'l1' }] })
  })

  it('pomija minione, a wyjazdy bez daty daje na koniec', () => {
    const out = buildTimeline(
      [trip('stary', '2026-11-01', '2026-11-05'), trip('kiedys', null)],
      [leave('stary-urlop', '2026-11-20', '2026-11-22')],
      today,
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ kind: 'trip', trip: { id: 'kiedys' } })
  })

  it('urlop, który już trwa, liczy się od dziś', () => {
    const [entry] = buildTimeline([], [leave('l', '2026-12-08', '2026-12-14')], today)
    expect(entry).toMatchObject({ kind: 'leave', countdown: 0, month: 'gru' })
  })
})
