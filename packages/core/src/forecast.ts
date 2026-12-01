import { type DayForecast, isSnowCode, isWetHour } from './briefing'
import type { LatLng } from './maps'

// Prognoza jednego dnia z Open-Meteo (bez klucza) — dla workera (wieczorne podsumowanie).

export async function dayForecast(at: LatLng, date: string): Promise<DayForecast | undefined> {
  return (await rangeForecast(at, date, date))[date]
}

/**
 * Prognoza kilku dni jednym zapytaniem (czat: pogoda wszystkich dni wyjazdu naraz). Osobne
 * zapytanie na dzień to tyle samo danych w kilku rundach — Open-Meteo przyjmuje zakres.
 */
export async function rangeForecast(
  at: LatLng,
  from: string,
  to: string,
): Promise<Record<string, DayForecast>> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: at.lat.toFixed(2),
    longitude: at.lng.toFixed(2),
    hourly: 'precipitation_probability,precipitation,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    start_date: from,
    end_date: to,
  }).toString()
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (!res?.ok) return {}
  // Zła odpowiedź (HTML, brak pól) = brak prognozy, nie wyjątek: podsumowanie idzie bez pogody.
  const b = (await res.json().catch(() => null)) as {
    hourly: {
      time: string[]
      precipitation_probability: number[]
      precipitation: number[]
      weather_code: number[]
    }
    daily: {
      time: string[]
      temperature_2m_max: number[]
      temperature_2m_min: number[]
      precipitation_probability_max: number[]
    }
  } | null
  if (!b?.hourly?.time || !b.daily) return {}
  // Deszcz w godzinach dnia (7–22): prawdopodobny albo z opadem. Śnieg to nie deszcz — godzin ze
  // śniegiem tu nie liczymy, żeby podsumowanie i „plan B” nie mówiły o deszczu, gdy sypie.
  const wetHours = new Map<string, string[]>()
  for (const [i, t] of b.hourly.time.entries()) {
    const hour = t.slice(11, 13)
    const wet =
      isWetHour(b.hourly.precipitation_probability?.[i] ?? 0, b.hourly.precipitation?.[i] ?? 0) &&
      !isSnowCode(b.hourly.weather_code?.[i] ?? 0)
    if (!wet || Number(hour) < 7 || Number(hour) > 22) continue
    const day = t.slice(0, 10)
    wetHours.set(day, [...(wetHours.get(day) ?? []), hour])
  }
  const out: Record<string, DayForecast> = {}
  // Odpowiedź bez `daily.time` (ale z resztą pól) opisuje pierwszy pytany dzień — zera zamiast
  // wyjątku, jak dotąd.
  const outDays = b.daily.time?.length ? b.daily.time : [from]
  for (const [i, day] of outDays.entries()) {
    out[day] = {
      max: b.daily.temperature_2m_max?.[i] ?? 0,
      min: b.daily.temperature_2m_min?.[i] ?? 0,
      rain: b.daily.precipitation_probability_max?.[i] ?? 0,
      rainHours: wetHours.get(day) ?? [],
    }
  }
  return out
}
