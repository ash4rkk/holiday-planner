// Daty kart to napisy 'YYYY-MM-DD' bez strefy; liczymy na UTC, żeby uniknąć przesunięć o dobę.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO_TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  // V8 przyjmuje dzień do 31 w każdym miesiącu („2027-02-30” → 2 marca) — sprawdzamy w obie strony.
  const ms = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value
}

export function isIsoTime(value: unknown): value is string {
  return typeof value === 'string' && ISO_TIME.test(value)
}

/** Minuty od północy z godziny `HH:MM`. */
export const clockMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** Godzina `HH:MM` z minut od północy (0–1439). */
export const clockOf = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Kolejne dni od `from` do `to` włącznie (pusta lista, gdy `to` < `from`). */
export function dateRange(from: string, to: string): string[] {
  const n = daysBetween(from, to)
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(from, i))
}

/** Dzisiejsza data w lokalnej strefie urządzenia. */
export function todayLocal(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Strefa „domowa” planera: serwer liczy w niej „dziś” (kontenery chodzą w UTC). */
export const HOME_TIMEZONE = 'Europe/Warsaw'

/**
 * Dzisiejsza data w podanej strefie. Na serwerze zamiast `todayLocal()`: kontener chodzi w UTC,
 * więc między północą a 1:00 (latem 2:00) czasu polskiego „dziś” serwera było jeszcze wczoraj.
 */
export function todayIn(timeZone = HOME_TIMEZONE, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now)
  } catch {
    return todayLocal(now) // nieznana strefa
  }
}

const weekday = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', timeZone: 'UTC' })
const dayMonth = new Intl.DateTimeFormat('pl-PL', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})
const dayMonthShort = new Intl.DateTimeFormat('pl-PL', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/** 'pon., 14 lipca' */
export function formatDayHeader(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  return `${weekday.format(d)}, ${dayMonth.format(d)}`
}

/** '14 lipca' */
export function formatDayMonth(date: string): string {
  return dayMonth.format(new Date(`${date}T00:00:00Z`))
}

/** '14 lip' */
export function formatShortDate(date: string): string {
  return dayMonthShort.format(new Date(`${date}T00:00:00Z`))
}

/** '14–21 lipca 2027' / '28 lip – 3 sie 2027' */
export function formatDateSpan(start?: string | null, end?: string | null): string {
  if (!start) return 'bez dat'
  const full = new Intl.DateTimeFormat('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const s = new Date(`${start}T00:00:00Z`)
  if (!end || end === start) return full.format(s)
  const e = new Date(`${end}T00:00:00Z`)
  if (s.getUTCFullYear() === e.getUTCFullYear() && s.getUTCMonth() === e.getUTCMonth()) {
    return `${s.getUTCDate()}–${full.format(e)}`
  }
  return `${formatShortDate(start)} – ${full.format(e)}`
}
