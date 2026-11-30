import type { CardSnapshot } from './cards'
import { formatShortDate, isIsoDate } from './dates'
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
