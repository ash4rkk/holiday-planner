import 'server-only'
import {
  type CardSnapshot,
  type DayForecast,
  dateRange,
  dayLegs,
  formatDayHeader,
  rainSpans,
  TRAVEL_MODE_LABELS,
  weatherPlace,
} from '@planer/core'
import type { Trip } from '@planer/core/db'
import { rangeForecast } from '@planer/core/forecast'
import { planLeg } from '@planer/core/routes'
import { memoCache } from '@/lib/memo-cache'

// Dojazdy i pogoda dla czatu. Dwie zasady: ani jedno nowe zapytanie do Google ani OSRM (czytamy
// tylko to, co aplikacja już policzyła i ma w `route_cache`), a całość idzie w treść pytania, nie
// w prompt systemowy — inaczej prognoza zmieniałaby kontekst co godzinę i psuła cache promptu.

// Prognoza w pamięci procesu na pół godziny, jak w `/api/weather`: kilka pytań po kolei nie pyta
// Open-Meteo od nowa.
const forecastCache = memoCache<Record<string, DayForecast>>(30 * 60_000)

/** Ile dni wokół „dziś” opisujemy; dalsze dni i tak nie mają jeszcze rozkładów ani prognozy. */
const DAYS_AHEAD = 7
const MAX_LEGS = 10

/**
 * Blok „co już wiemy o dniach” do dopisania pod pytaniem: prognoza (Open-Meteo, bez klucza) i czasy
 * dojazdów z cache. Puste, gdy nie ma czego pokazać.
 */
export async function dayFacts(trip: Trip, cards: CardSnapshot[], today: string): Promise<string> {
  if (!trip.startDate) return ''
  const from = today > trip.startDate ? today : trip.startDate
  const to = trip.endDate ?? trip.startDate
  if (from > to) return ''
  const days = dateRange(from, to).slice(0, DAYS_AHEAD)
  const live = cards.filter((c) => !c.deletedAt)
  const byId = new Map(live.map((c) => [c.id, c]))
  const lines: string[] = []
  // Pogoda jednym zapytaniem na cały zakres: miejsce bierzemy z pierwszego dnia (wyjazd trzyma się
  // jednej okolicy, a przy ~1 km dokładności różnice nie mają znaczenia).
  const place = weatherPlace(live, days[0] as string)
  const from0 = days[0] as string
  const to0 = days.at(-1) as string
  const forecasts: Record<string, DayForecast> = place
    ? await forecastCache(`${place.lat.toFixed(2)},${place.lng.toFixed(2)}|${from0}|${to0}`, () =>
        rangeForecast(place, from0, to0),
      ).catch(() => ({}))
    : {}

  for (const date of days) {
    const parts: string[] = []
    const forecast = forecasts[date]
    if (forecast)
      parts.push(
        `${Math.round(forecast.max)}°/${Math.round(forecast.min)}°${
          forecast.rainHours.length
            ? `, deszcz ${rainSpans(forecast.rainHours)}`
            : forecast.rain >= 50
              ? `, deszcz ${forecast.rain}%`
              : ''
        }`,
      )
    const legs = dayLegs(live, date).filter((leg) => leg.route)
    const travel: string[] = []
    for (const leg of legs.slice(0, MAX_LEGS)) {
      const { plan } = await planLeg(
        {
          date,
          from: leg.route?.from as { lat: number; lng: number },
          to: leg.route?.to as { lat: number; lng: number },
          ...(leg.leaveAt && { leaveAt: leg.leaveAt }),
          ...(leg.arriveBy && { arriveBy: leg.arriveBy }),
          ...(leg.mode && { mode: leg.mode }),
          ...(leg.dayOffset && { dayOffset: leg.dayOffset }),
        },
        trip,
        { cacheOnly: true },
      ).catch(() => ({ plan: null }))
      if (!plan) continue
      // Odcinek bez karty na końcu to dojazd z noclegu albo powrót do niego.
      const what = (id?: string) => (id ? byId.get(id)?.title || 'bez tytułu' : 'nocleg')
      travel.push(
        `${what(leg.from)} → ${what(leg.to)}: ${plan.minutes} min ${TRAVEL_MODE_LABELS[plan.mode]}`,
      )
    }
    if (travel.length) parts.push(`dojazdy: ${travel.join('; ')}`)
    if (parts.length) lines.push(`- ${formatDayHeader(date)} (${date}): ${parts.join(' · ')}`)
  }
  if (!lines.length) return ''
  return [
    '[pogoda i czasy dojazdu, które aplikacja już policzyła — korzystaj z nich zamiast szacować]',
    ...lines,
  ].join('\n')
}
