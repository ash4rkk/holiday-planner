import { BOOKING_LEAD_DAYS, bookingTodo } from './booking'
import type { CardSnapshot, CardType } from './cards'
import { formatShortDate, todayIn } from './dates'

// Przypomnienia z kart: data + godzina (czas lokalny miejsca wyjazdu) − wyprzedzenie.
// Tylko po stronie serwera (Temporal w Node 26; przeglądarki go jeszcze nie mają wszędzie).

/** Wyprzedzenie przypomnienia w minutach wg typu karty; brak typu = bez przypomnienia. */
export type ReminderDefaults = Partial<Record<CardType, number>>

/**
 * Domyślne wyprzedzenie wg typu, gdy karta nie ma własnego; notatki bez przypomnień. Ustawienia
 * aplikacji (`app_settings`, klucz `reminders`) mogą je zmienić.
 */
export const DEFAULT_REMIND_MIN: ReminderDefaults = {
  transport: 180,
  stay: 120,
  sight: 60,
  food: 60,
}

/** Najdłuższe wyprzedzenie: 30 dni. */
const MAX_REMIND_MIN = 30 * 1440

export type ReminderRow = { cardId: string; fireAt: Date; title: string; body: string }

function before(min: number): string {
  if (min >= 1440 && min % 1440 === 0) return min === 1440 ? 'jutro' : `za ${min / 1440} dni`
  const h = Math.floor(min / 60)
  const m = min % 60
  return `za ${h ? `${h} h` : ''}${h && m ? ' ' : ''}${m ? `${m} min` : ''}`
}

/**
 * Przypomnienie o bilecie: trzy dni przed terminem, o 10:00 w strefie wyjazdu. Klucz przypomnień to
 * (wyjazd, karta, godzina), więc to osobny wiersz obok przypomnienia o samej karcie.
 */
function bookingReminder(
  card: CardSnapshot,
  tripTitle: string,
  timezone: string,
  today: string,
  now?: Date,
): ReminderRow | undefined {
  const by = card.booking?.by
  if (!by || !bookingTodo(card, today)) return undefined
  try {
    const fire = Temporal.PlainDate.from(by)
      .subtract({ days: BOOKING_LEAD_DAYS })
      .toZonedDateTime({ timeZone: timezone, plainTime: '10:00' })
    if (now && fire.epochMilliseconds <= now.getTime()) return undefined
    return {
      cardId: card.id,
      fireAt: new Date(fire.epochMilliseconds),
      title: card.title || 'karta bez tytułu',
      body: [`bilety do ${formatShortDate(by)}`, card.booking?.url, tripTitle]
        .filter(Boolean)
        .join(' · '),
    }
  } catch {
    return undefined // zła data albo nieznana strefa
  }
}

export function computeReminders(
  cards: CardSnapshot[],
  tripTitle: string,
  timezone: string,
  defaults: ReminderDefaults = DEFAULT_REMIND_MIN,
  /** Teraz — karty, które już się zaczęły, pomijamy (bez `now` liczy wszystkie, np. w testach). */
  now?: Date,
): ReminderRow[] {
  const out: ReminderRow[] = []
  // „Dziś” w strefie wyjazdu — termin biletu liczy się tam, gdzie się go kupuje.
  const today = todayIn(timezone, now)
  for (const card of cards) {
    // Szkic z importu czeka na „zatwierdź” — do tego czasu bez powiadomień (może być odrzucony).
    if (card.deletedAt || card.skipped || card.aiDraft || card.variantOf) continue
    // Bilet z terminem przypominamy niezależnie od tego, czy karta ma już dzień i godzinę.
    const booking = bookingReminder(card, tripTitle, timezone, today, now)
    if (booking) out.push(booking)
    if (!card.date || !card.time) continue
    const remind = card.remindMin ?? defaults[card.type]
    // Pole z dokumentu Yjs (od klienta): ułamek albo ogromna liczba rzuciłyby wyjątkiem Temporal
    // i zatrzymały przypomnienia całego wyjazdu.
    if (!Number.isInteger(remind) || (remind as number) <= 0 || (remind as number) > MAX_REMIND_MIN)
      continue
    let fireAt: Date
    try {
      const start = Temporal.PlainDateTime.from(`${card.date}T${card.time}`).toZonedDateTime(
        timezone,
      )
      // Karta, która już się zaczęła (np. dopisana do planu po fakcie), nie dostaje przypomnienia:
      // worker wysyła wszystko z ostatnich 2 h, więc przyszłoby „za 1 h” o czymś, co minęło.
      if (now && start.epochMilliseconds <= now.getTime()) continue
      fireAt = new Date(start.subtract({ minutes: remind as number }).epochMilliseconds)
    } catch {
      continue // zła data/godzina albo nieznana strefa
    }
    out.push({
      cardId: card.id,
      fireAt,
      title: card.title || 'karta bez tytułu',
      body: [
        `${before(remind as number)} · ${card.time}`,
        card.location?.name && `⌖ ${card.location.name}`,
        tripTitle,
      ]
        .filter(Boolean)
        .join(' · '),
    })
  }
  return out
}

/** Odcisk kart do wykrywania, co zmieniła druga osoba (treść, pola, kosz). */
export function cardsDigest(cards: CardSnapshot[]): Map<string, string> {
  return new Map(
    cards.map((c) => [
      c.id,
      JSON.stringify([
        c.title,
        c.preview,
        c.type,
        c.date,
        c.endDate,
        c.time,
        c.status,
        c.location?.name,
        c.deletedAt,
      ]),
    ]),
  )
}

/** Tytuły kart zmienionych między dwoma odciskami (nowe, zmienione, usunięte). */
export function changedTitles(
  before: Map<string, string>,
  after: Map<string, string>,
  cards: CardSnapshot[],
): string[] {
  const ids = new Set<string>()
  for (const [id, digest] of after) if (before.get(id) !== digest) ids.add(id)
  for (const id of before.keys()) if (!after.has(id)) ids.add(id)
  const titles = new Map(cards.map((c) => [c.id, c.title || 'karta bez tytułu']))
  return [...ids].map((id) => titles.get(id) ?? 'usunięta karta')
}

export function changesBody(titles: string[]): string {
  if (titles.length <= 3) return titles.join(', ')
  return `${titles.slice(0, 2).join(', ')} i ${titles.length - 2} inne`
}
