// Udawana komunikacja na dev: bez klucza Google lokalnie każdy dłuższy odcinek kończył się „brakiem
// połączenia”, więc nie było jak oglądać osi przejazdu, zmiany kursu ani cen. Tu z trasy pieszej OSRM
// powstaje wiarygodny przejazd: dojście na przystanek, jedna linia z kursami co 10 minut, dojście
// na miejsce. Tylko `next dev` (sprawdza `planLeg`); na produkcji bez klucza zostaje „no-key”.

import { shiftClock } from './gaps'
import type { LegDraft } from './route-plan'

/** Odjazdy co tyle minut (:00, :10, …). */
const EVERY_MIN = 10

const LINES = [
  { line: '28E', vehicle: 'tramwaj', stop: 'przystanek' },
  { line: '15E', vehicle: 'tramwaj', stop: 'przystanek' },
  { line: '728', vehicle: 'autobus', stop: 'przystanek' },
  { line: 'M', vehicle: 'metro', stop: 'stacja' },
] as const

const STOPS = [
  'Rossio',
  'Martim Moniz',
  'Cais do Sodré',
  'Baixa-Chiado',
  'Praça da Figueira',
  'Belém',
]

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/**
 * Przejazd zbudowany z trasy pieszej. Ten sam odcinek daje zawsze tę samą linię i przystanki
 * (wybór z długości trasy), a godziny trzymają się `arriveBy` / `leaveAt` jak u Google:
 * przy `arriveBy` ostatni kurs, z którym się zdąży, przy `leaveAt` pierwszy możliwy.
 */
export function demoTransit(
  walking: Pick<LegDraft, 'minutes' | 'km' | 'polyline'>,
  when: { leaveAt?: string; arriveBy?: string },
): LegDraft {
  const walkBefore = clamp(Math.round(walking.minutes * 0.15), 2, 8)
  const ride = Math.max(4, Math.round(walking.minutes * 0.4))
  const walkAfter = clamp(Math.round(walking.minutes * 0.12), 1, 6)
  const seed = Math.round((walking.km ?? walking.minutes / 12) * 10)
  const pick = LINES[seed % LINES.length] as (typeof LINES)[number]
  const from = STOPS[seed % STOPS.length] as string
  const to = STOPS[(seed + 2) % STOPS.length] as string
  const headsign = STOPS[(seed + 4) % STOPS.length] as string

  let departs: string
  if (when.arriveBy) {
    const latest = minutesOf(shiftClock(when.arriveBy, -(ride + walkAfter)))
    departs = shiftClock('00:00', latest - (latest % EVERY_MIN))
  } else {
    const earliest = minutesOf(shiftClock(when.leaveAt ?? '12:00', walkBefore))
    departs = shiftClock('00:00', Math.ceil(earliest / EVERY_MIN) * EVERY_MIN)
  }

  return {
    minutes: walkBefore + ride + walkAfter,
    mode: 'transit',
    km: walking.km,
    departAt: shiftClock(departs, -walkBefore),
    polyline: walking.polyline,
    steps: [
      { kind: 'walk', minutes: walkBefore },
      {
        kind: 'transit',
        minutes: ride,
        line: pick.line,
        vehicle: pick.vehicle,
        from: `${from} (${pick.stop})`,
        to: `${to} (${pick.stop})`,
        stops: Math.max(1, Math.round(ride / 2)),
        departs,
        headsign,
      },
      { kind: 'walk', minutes: walkAfter },
    ],
  }
}
