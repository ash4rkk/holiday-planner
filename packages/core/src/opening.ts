import type { CardSnapshot } from './cards'
import { spanMin } from './cards'
import { isIsoDate, isIsoTime } from './dates'

// Godziny otwarcia karty: AI sprawdza je raz w sieci i zapisuje na karcie, a kolizję z godziną
// karty liczymy już sami — etykieta odświeża się przy każdym przeniesieniu, bez pytania AI.

/** Przedział otwarcia w ciągu dnia; `to` mniejsze od `from` to domknięcie po północy. */
export type OpeningSpan = { from: string; to: string }

export type OpeningHours = {
  /** Przedziały na dni tygodnia, od poniedziałku (7 wpisów); pusta tablica = zamknięte. */
  week: OpeningSpan[][]
  /** Wyjątki na konkretne daty (święta, przerwa zimowa); pusta tablica = zamknięte. */
  dates?: Record<string, OpeningSpan[]>
  /** Jedno zdanie od AI, gdy godziny są warunkowe („ostatnie wejście 45 min przed”). */
  note?: string
  /** Oficjalna strona, z której godziny pochodzą. */
  source?: string
  /** Kiedy sprawdzone (ISO) — po pół roku warto sprawdzić ponownie. */
  checkedAt: string
}

const DAY_NAMES = [
  'poniedziałek',
  'wtorek',
  'środę',
  'czwartek',
  'piątek',
  'sobotę',
  'niedzielę',
] as const

const minutesOf = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}

/** Poniedziałek = 0 … niedziela = 6 (daty czytamy w UTC, jak resztę dat wyjazdu). */
export function weekdayIndex(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
}

/** `10:00-18:00`, `10:00-13:00,14:00-18:00`, `24h`, pusty tekst = zamknięte. */
export function parseSpans(text: unknown): OpeningSpan[] {
  if (typeof text !== 'string') return []
  const raw = text.trim().toLowerCase()
  if (!raw || raw === 'zamknięte' || raw === 'closed') return []
  if (raw === '24h' || raw === '0:00-24:00' || raw === '00:00-24:00')
    return [{ from: '00:00', to: '23:59' }]
  const out: OpeningSpan[] = []
  for (const part of raw.split(/[,;]/)) {
    const m = part.trim().match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/)
    if (!m) continue
    const from = m[1]?.padStart(5, '0') as string
    const to = m[2]?.padStart(5, '0') as string
    if (!isIsoTime(from) || !isIsoTime(to)) continue
    out.push({ from, to })
  }
  return out
}

/** Wejście od modelu → godziny otwarcia karty albo `undefined`, gdy nic sensownego nie przyszło. */
export function parseOpening(input: unknown, now = new Date()): OpeningHours | undefined {
  const o = (input ?? {}) as Record<string, unknown>
  const week = Array.isArray(o.week) ? o.week.slice(0, 7).map(parseSpans) : []
  while (week.length < 7) week.push([])
  const dates: Record<string, OpeningSpan[]> = {}
  if (Array.isArray(o.exceptions)) {
    for (const item of o.exceptions.slice(0, 30)) {
      const e = (item ?? {}) as Record<string, unknown>
      if (isIsoDate(e.date)) dates[e.date] = parseSpans(e.hours)
    }
  }
  // Same zera (model nic nie wiedział) to nie są godziny otwarcia.
  if (!week.some((day) => day.length) && !Object.keys(dates).length) return undefined
  const note = typeof o.note === 'string' ? o.note.trim().slice(0, 300) : ''
  const source = typeof o.source === 'string' ? o.source.trim().slice(0, 300) : ''
  return {
    week,
    ...(Object.keys(dates).length && { dates }),
    ...(note && { note }),
    ...(source && /^https?:\/\//.test(source) && { source }),
    checkedAt: now.toISOString(),
  }
}

/** Przedziały otwarcia na konkretny dzień (wyjątek na datę wygrywa z dniem tygodnia). */
export function spansOn(opening: OpeningHours, date: string): OpeningSpan[] {
  return opening.dates?.[date] ?? opening.week[weekdayIndex(date)] ?? []
}

export type OpeningProblem = {
  kind: 'closed' | 'early' | 'late' | 'tight'
  /** Krótka etykieta na kartę, małymi literami. */
  label: string
}

/** Ile minut przed zamknięciem nie warto już wchodzić. */
const TIGHT_MIN = 20

/** Po tylu dniach sprawdzone dane (godziny, rezerwacja) warto sprawdzić ponownie. */
export const OPENING_STALE_DAYS = 180

/** Czy sprawdzenie jest na tyle stare, że nie ma co na nim polegać; zła data = stare. */
export function checkStale(checkedAt: string, now = new Date()): boolean {
  const checked = Date.parse(checkedAt)
  if (!Number.isFinite(checked)) return true
  return now.getTime() - checked > OPENING_STALE_DAYS * 86_400_000
}

/** Czy godziny są na tyle stare, że nie ma co na nich polegać. */
export function openingStale(opening: OpeningHours, now = new Date()): boolean {
  return checkStale(opening.checkedAt, now)
}

/**
 * Czy godzina karty gra z godzinami otwarcia. `undefined` = wszystko w porządku albo nie ma czego
 * sprawdzać (karta bez dnia, bez godziny albo bez sprawdzonych godzin).
 */
export function openingProblem(
  card: Pick<CardSnapshot, 'date' | 'time' | 'durationMin' | 'endTime' | 'endDate' | 'opening'> &
    Partial<Pick<CardSnapshot, 'type'>>,
): OpeningProblem | undefined {
  const opening = card.opening
  if (!opening || !card.date || !card.time) return undefined
  const spans = spansOn(opening, card.date)
  if (!spans.length)
    return { kind: 'closed', label: `zamknięte w ${DAY_NAMES[weekdayIndex(card.date)]}` }
  const start = minutesOf(card.time)
  const open = Math.min(...spans.map((s) => minutesOf(s.from)))
  const close = Math.max(...spans.map((s) => minutesOf(s.to)))
  if (start < open) return { kind: 'early', label: `otwierają o ${spans[0]?.from}` }
  if (start >= close) return { kind: 'late', label: `zamykają o ${closeLabel(spans)}` }
  // W przerwie w ciągu dnia (np. 13:00–14:00) też jest zamknięte.
  if (!spans.some((s) => start >= minutesOf(s.from) && start < minutesOf(s.to)))
    return { kind: 'closed', label: 'przerwa w tych godzinach' }
  const span = spanMin(card)
  if (span && start + span > close + TIGHT_MIN)
    return { kind: 'tight', label: `zamykają o ${closeLabel(spans)}` }
  return undefined
}

const closeLabel = (spans: OpeningSpan[]) =>
  spans.reduce(
    (last, s) => (minutesOf(s.to) > minutesOf(last.to) ? s : last),
    spans[0] as OpeningSpan,
  ).to

const SHORT_DAYS = ['pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'] as const

const spansLabel = (spans: OpeningSpan[]) =>
  spans.length ? spans.map((s) => `${s.from}–${s.to}`).join(', ') : 'zamknięte'

/** „pon–pt 10:00–18:00 · sob 10:00–14:00 · nd zamknięte” — dni z tymi samymi godzinami razem. */
export function openingSummary(opening: OpeningHours): string {
  const parts: string[] = []
  let from = 0
  for (let day = 0; day <= 7; day++) {
    const same =
      day < 7 && spansLabel(opening.week[day] ?? []) === spansLabel(opening.week[from] ?? [])
    if (same) continue
    const range =
      day - from > 1 ? `${SHORT_DAYS[from]}–${SHORT_DAYS[day - 1]}` : (SHORT_DAYS[from] as string)
    parts.push(`${range} ${spansLabel(opening.week[from] ?? [])}`)
    from = day
  }
  const exceptions = Object.entries(opening.dates ?? {}).map(
    ([date, spans]) => `${date}: ${spansLabel(spans)}`,
  )
  return [...parts, ...exceptions].join(' · ')
}

/**
 * Godziny do jednej linii na wydruk, eksport i link dla rodziny: karta z dniem dostaje godziny
 * tego dnia (i ostrzeżenie, gdy nie grają), karta bez dnia — cały tydzień.
 */
export function openingLine(
  card: Pick<CardSnapshot, 'date' | 'time' | 'durationMin' | 'endTime' | 'endDate' | 'opening'> &
    Partial<Pick<CardSnapshot, 'type'>>,
): string | undefined {
  const opening = card.opening
  if (!opening) return undefined
  if (!card.date) return `godziny: ${openingSummary(opening)}`
  const spans = spansOn(opening, card.date)
  const problem = openingProblem(card)
  const hours = spans.length ? `otwarte ${spans.map((s) => `${s.from}–${s.to}`).join(', ')}` : ''
  if (problem) return hours ? `● ${problem.label} (${hours})` : `● ${problem.label}`
  return hours || undefined
}
