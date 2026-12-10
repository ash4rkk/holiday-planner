import { daysBetween } from '@planer/core'

// Oś roku na /trips: trwające i nadchodzące wyjazdy razem z urlopem, który nie ma jeszcze wyjazdu.
// Czysta logika (bez Reacta i bazy), żeby dało się ją przetestować.

export type TimelineTrip = { id: string; startDate: string | null; endDate: string | null }
export type TimelineLeave = {
  id: string
  startDate: string
  endDate: string
  person: string | null
  approved: boolean
}

export type TimelineEntry<T extends TimelineTrip, L extends TimelineLeave> =
  | {
      kind: 'trip'
      trip: T
      current: boolean
      /** Dni do wyjazdu (tylko nadchodzące z datą). */
      countdown?: number
      /** Urlop w czasie wyjazdu (kto: imię albo `null` = oboje). */
      leave: L[]
      /** Pierwsza pozycja w miesiącu: podpis na osi („gru”, „sty 2027”). */
      month?: string
    }
  | {
      kind: 'leave'
      period: L
      countdown: number
      month?: string
    }

const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) =>
  a.start <= b.end && b.start <= a.end

/**
 * Pozycje osi od dziś: wyjazdy (trwające i nadchodzące) oraz okresy urlopu bez wyjazdu, po dacie
 * początku. Urlop, który pokrywa się z wyjazdem, nie ma osobnej pozycji — jest przy wyjeździe.
 * Wyjazdy bez daty na końcu. Podpis miesiąca przy pierwszej pozycji każdego miesiąca, z rokiem,
 * gdy to nie bieżący rok.
 */
export function buildTimeline<T extends TimelineTrip, L extends TimelineLeave>(
  trips: T[],
  leave: L[],
  today: string,
): TimelineEntry<T, L>[] {
  const span = (t: TimelineTrip) => ({
    start: t.startDate as string,
    end: t.endDate ?? (t.startDate as string),
  })
  const dated = trips.filter((t) => t.startDate && span(t).end >= today)
  const undated = trips.filter((t) => !t.startDate)
  const free = leave.filter(
    (p) =>
      p.endDate >= today &&
      !dated.some((t) => overlaps(span(t), { start: p.startDate, end: p.endDate })),
  )

  const entries: (TimelineEntry<T, L> & { at: string })[] = [
    ...dated.map((trip) => {
      const s = span(trip)
      const current = s.start <= today
      return {
        kind: 'trip' as const,
        trip,
        current,
        ...(!current && { countdown: daysBetween(today, s.start) }),
        leave: leave.filter((p) => overlaps(s, { start: p.startDate, end: p.endDate })),
        at: current ? today : s.start,
      }
    }),
    ...free.map((period) => ({
      kind: 'leave' as const,
      period,
      countdown: Math.max(0, daysBetween(today, period.startDate)),
      at: period.startDate < today ? today : period.startDate,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at) || (a.kind === 'trip' ? -1 : 1))

  const year = today.slice(0, 4)
  let lastMonth = ''
  const out: TimelineEntry<T, L>[] = entries.map(({ at, ...entry }) => {
    const key = at.slice(0, 7)
    if (key === lastMonth) return entry
    lastMonth = key
    const name = MONTHS[Number(at.slice(5, 7)) - 1] as string
    return { ...entry, month: at.slice(0, 4) === year ? name : `${name} ${at.slice(0, 4)}` }
  })
  for (const trip of undated) out.push({ kind: 'trip', trip, current: false, leave: [] })
  return out
}
