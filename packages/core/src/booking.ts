import type { CardSnapshot } from './cards'
import { daysBetween, formatShortDate, isIsoDate } from './dates'
import { checkStale } from './opening'
import { safeUrl } from './proposals'

// Rezerwacja karty: czy trzeba kupić bilet albo zarezerwować stolik, gdzie to zrobić i do kiedy.
// AI sprawdza to raz na oficjalnej stronie obiektu (razem z godzinami otwarcia), a dalej pilnuje już
// aplikacja: status „do rezerwacji”, przycisk „bilety” i przypomnienie przed terminem.
// To nie to samo co „bilety dnia” — tam chodzi o pliki PDF na telefonie.

export type Booking = {
  /** `false` to też odpowiedź: wejście bez biletu, karta przestaje się o niego dopraszać. */
  required: boolean
  /** Oficjalna strona sprzedaży albo rezerwacji. */
  url?: string
  /** Do kiedy trzeba kupić albo zarezerwować (YYYY-MM-DD). */
  by?: string
  /** Jedno zdanie: dla kogo taniej, ile biletów na godzinę, co zabrać. */
  note?: string
  /** Kiedy sprawdzone (ISO) — po pół roku warto sprawdzić ponownie. */
  checkedAt: string
}

/** Wejście od modelu → rezerwacja karty albo `undefined`, gdy nic sensownego nie przyszło. */
export function parseBooking(input: unknown, now = new Date()): Booking | undefined {
  const o = (input ?? {}) as Record<string, unknown>
  if (typeof o.needs_booking !== 'boolean') return undefined
  const url = safeUrl(o.tickets_url)
  const by = isIsoDate(o.booking_by) ? o.booking_by : undefined
  const note = typeof o.booking_note === 'string' ? o.booking_note.trim().slice(0, 300) : ''
  // „Nie trzeba biletu” bez niczego więcej to pełna odpowiedź; „trzeba” bez linku też (model mógł
  // nie znaleźć kasy, a sama informacja i tak jest przydatna).
  return {
    required: o.needs_booking,
    ...(url && { url }),
    ...(by && { by }),
    ...(note && { note }),
    checkedAt: now.toISOString(),
  }
}

/** Adres kasy bez `www.` („coopculture.it”); pusto, gdy linku nie ma albo jest zepsuty. */
export function bookingHost(booking: Pick<Booking, 'url'>): string {
  if (!booking.url) return ''
  try {
    return new URL(booking.url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export const bookingStale = (booking: Booking, now = new Date()) =>
  checkStale(booking.checkedAt, now)

/** Ile dni przed terminem przypominamy o kupnie biletu. */
export const BOOKING_LEAD_DAYS = 3

export type BookingTodo = {
  /** Krótko na kartę, małymi literami: „do rezerwacji”, „bilety do 11 gru”. */
  label: string
  /** Termin minął, a karta nie jest zarezerwowana. */
  late: boolean
}

/**
 * Co karta ma jeszcze do załatwienia z rezerwacją. `undefined` = nic: bilet niepotrzebny, już
 * zarezerwowane albo nikt tego nie sprawdzał.
 */
export function bookingTodo(
  card: Pick<CardSnapshot, 'booking' | 'status' | 'deletedAt' | 'skipped'>,
  today: string,
): BookingTodo | undefined {
  const booking = card.booking
  if (!booking?.required || card.deletedAt || card.skipped) return undefined
  if (card.status === 'booked') return undefined
  if (!booking.by) return { label: 'do rezerwacji', late: false }
  return {
    label: `bilety do ${formatShortDate(booking.by)}`,
    late: booking.by < today,
  }
}

export type BookingRow = {
  id: string
  title: string
  /** „do 11 gru” albo „bez terminu”. */
  label: string
  /** Termin minął. */
  late: boolean
  /** Do terminu najwyżej `BOOKING_LEAD_DAYS` dni. */
  soon: boolean
}

export type BookingSummary = {
  booked: number
  total: number
  /** Co jeszcze do zarezerwowania: najpierw po terminie, potem wg terminu, na końcu bez terminu. */
  todo: BookingRow[]
}

/**
 * Rezerwacje wyjazdu: ile kart zarezerwowanych z wszystkich, które rezerwacji wymagają. Liczą się
 * karty w planie (z dniem, bez wariantów, szkiców, kosza i pominiętych). Do zrobienia jest karta
 * ze statusem „do rezerwacji” albo z biletem wymaganym przez `booking` (sprawdzone przez AI).
 */
export function bookingSummary(
  cards: Pick<
    CardSnapshot,
    | 'id'
    | 'title'
    | 'date'
    | 'status'
    | 'booking'
    | 'deletedAt'
    | 'skipped'
    | 'variantOf'
    | 'aiDraft'
  >[],
  today: string,
): BookingSummary {
  let booked = 0
  const todo: (BookingRow & { by?: string; date: string })[] = []
  for (const c of cards) {
    if (!c.date || c.deletedAt || c.skipped || c.variantOf || c.aiDraft) continue
    if (c.status === 'booked') {
      booked++
      continue
    }
    if (c.status !== 'missing' && !bookingTodo(c, today)) continue
    const by = c.booking?.required ? c.booking.by : undefined
    const left = by ? daysBetween(today, by) : undefined
    todo.push({
      id: c.id,
      title: c.title || 'bez tytułu',
      label: by ? `do ${formatShortDate(by)}` : 'bez terminu',
      late: left !== undefined && left < 0,
      soon: left !== undefined && left >= 0 && left <= BOOKING_LEAD_DAYS,
      by,
      date: c.date,
    })
  }
  todo.sort(
    (a, b) =>
      Number(b.late) - Number(a.late) ||
      (a.by && b.by ? a.by.localeCompare(b.by) : Number(Boolean(b.by)) - Number(Boolean(a.by))) ||
      a.date.localeCompare(b.date),
  )
  return {
    booked,
    total: booked + todo.length,
    todo: todo.map(({ by: _by, date: _date, ...row }) => row),
  }
}
