import { formatAmount, sameAmount, withoutAmounts } from './amounts'
import type { Booking } from './booking'
import { CARD_STATUS_LABELS, CARD_TYPE_LABELS, type CardSnapshot } from './cards'
import { formatShortDate } from './dates'
import { type OpeningHours, openingSummary } from './opening'
import type { CardChange } from './proposals'

// Nieaktualna propozycja zmiany: między propozycją AI a „zastosuj” ktoś zmienił kartę (druga
// osoba, ręczna poprawka). Zmiana pamięta stan „było” (`before`) pól, które zmienia; pole, które
// ma w karcie inną wartość niż „było” i inną niż to, co AI chce, czyni zmianę nieaktualną —
// zastosowanie nadpisałoby czyjąś poprawkę. Pole równe temu, co AI chce, to „zastosowana”.

type Field<T> = {
  label: string
  /** Czy zmiana dotyka tego pola. */
  in: (change: CardChange) => boolean
  read: (card: CardSnapshot) => T
  wants: (change: CardChange, before: T) => T
  show: (value: T) => string
}

const field = <T>(f: Field<T>) => f

const day = (d: string | null) => (d ? formatShortDate(d) : 'bez dnia')
const yesNo = (v: boolean) => (v ? 'tak' : 'nie')

const FIELDS = {
  date: field<string | null>({
    label: 'dzień',
    in: (c) => Boolean(c.date || c.toIdeas),
    read: (card) => card.date ?? null,
    wants: (c) => (c.toIdeas ? null : (c.date ?? null)),
    show: day,
  }),
  time: field<string | null>({
    label: 'godzina',
    in: (c) => c.time !== undefined,
    read: (card) => card.time ?? null,
    wants: (c) => c.time ?? null,
    show: (t) => t ?? 'bez godziny',
  }),
  durationMin: field<number | null>({
    label: 'czas',
    in: (c) => c.durationMin !== undefined,
    read: (card) => card.durationMin ?? null,
    wants: (c) => c.durationMin ?? null,
    show: (m) => (m ? `${m} min` : 'bez czasu'),
  }),
  endDate: field<string | null>({
    label: 'koniec',
    in: (c) => Boolean(c.endDate),
    read: (card) => card.endDate ?? null,
    wants: (c) => c.endDate ?? null,
    show: (d) => (d ? formatShortDate(d) : '—'),
  }),
  endTime: field<string | null>({
    label: 'przyjazd',
    in: (c) => Boolean(c.endTime),
    read: (card) => card.endTime ?? null,
    wants: (c) => c.endTime ?? null,
    show: (t) => t ?? '—',
  }),
  destination: field<string | null>({
    label: 'cel',
    in: (c) => Boolean(c.destination ?? c.destinationName),
    read: (card) => card.destination?.name ?? null,
    wants: (c) => c.destination?.name ?? c.destinationName ?? null,
    show: (n) => n ?? '—',
  }),
  type: field<CardSnapshot['type']>({
    label: 'typ',
    in: (c) => Boolean(c.type),
    read: (card) => card.type,
    wants: (c, before) => c.type ?? before,
    show: (t) => CARD_TYPE_LABELS[t],
  }),
  pinned: field<boolean>({
    label: 'przypięta',
    in: (c) => c.pinned !== undefined,
    read: (card) => Boolean(card.pinned),
    wants: (c) => Boolean(c.pinned),
    show: yesNo,
  }),
  status: field<CardSnapshot['status'] | null>({
    label: 'status',
    in: (c) => c.status !== undefined,
    read: (card) => card.status ?? null,
    wants: (c) => c.status ?? null,
    show: (s) => (s ? CARD_STATUS_LABELS[s] : 'bez statusu'),
  }),
  location: field<string | null>({
    label: 'miejsce',
    in: (c) => Boolean(c.location || c.place || c.address),
    read: (card) => card.location?.name ?? null,
    // Sam adres (bez nowej nazwy) zostawia nazwę z karty.
    wants: (c, before) => c.location?.name ?? c.place ?? before,
    show: (n) => n ?? '—',
  }),
  title: field<string>({
    label: 'tytuł',
    in: (c) => Boolean(c.title),
    read: (card) => withoutAmounts(card.title),
    wants: (c, before) => c.title ?? before,
    show: (t) => t || 'bez tytułu',
  }),
  skipped: field<boolean>({
    label: 'pominięta',
    in: (c) => c.skip !== undefined,
    read: (card) => Boolean(card.skipped),
    wants: (c) => Boolean(c.skip),
    show: yesNo,
  }),
  opening: field<OpeningHours | null>({
    label: 'godziny',
    in: (c) => Boolean(c.opening),
    read: (card) => card.opening ?? null,
    wants: (c) => c.opening ?? null,
    show: (o) => (o ? openingSummary(o) : '—'),
  }),
  booking: field<Booking | null>({
    label: 'bilety',
    in: (c) => Boolean(c.booking),
    read: (card) => card.booking ?? null,
    wants: (c) => c.booking ?? null,
    show: (b) =>
      b
        ? [b.required ? 'potrzebne' : 'niepotrzebne', b.by && `do ${formatShortDate(b.by)}`]
            .filter(Boolean)
            .join(' · ')
        : '—',
  }),
}

type FieldKey = keyof typeof FIELDS
type FieldValue<K extends FieldKey> = ReturnType<(typeof FIELDS)[K]['read']>

/** Stan „było” zmienianych pól. Linia i kwota mają „było” w samej zmianie (`old`). */
export type ChangeBefore = { [K in FieldKey]?: FieldValue<K> }

/** Pole nieaktualnej zmiany do pokazania: było · teraz · AI chce. */
export type StaleField = { label: string; before: string; now: string; wants: string }

const entries = Object.entries(FIELDS) as [FieldKey, Field<unknown>][]

/** Bieżące wartości pól, które zmiana zmienia — zapisywane przy normalizacji propozycji. */
export function changeBefore(change: CardChange, card: CardSnapshot): ChangeBefore {
  const before: Record<string, unknown> = {}
  for (const [key, f] of entries) if (f.in(change)) before[key] = f.read(card)
  return before as ChangeBefore
}

/** Porównanie wartości z JSON-a (kolejność kluczy po zapisie i odczycie bywa inna). */
function sameValue(a: unknown, b: unknown): boolean {
  const key = (v: unknown): string =>
    v && typeof v === 'object'
      ? Array.isArray(v)
        ? `[${v.map(key).join(',')}]`
        : `{${Object.keys(v)
            .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
            .sort()
            .map((k) => `${k}:${key((v as Record<string, unknown>)[k])}`)
            .join(',')}}`
      : JSON.stringify(v ?? null)
  return key(a) === key(b)
}

/**
 * Pola zmiany, które ktoś zmienił w karcie po propozycji (pusta lista = zmiana aktualna). Pole
 * zmienione dokładnie na to, co chce AI, nie liczy się — to zmiana zastosowana ręcznie. Stare
 * zapisane zmiany bez `before` są zawsze aktualne. `lines` to pełna treść karty (`cardLines`).
 */
export function changeStale(change: CardChange, card: CardSnapshot, lines: string[]): StaleField[] {
  const before = change.before as Record<string, unknown> | undefined
  if (!before) return []
  const stale: StaleField[] = []
  for (const [key, f] of entries) {
    if (!(key in before) || !f.in(change)) continue
    const was = before[key]
    const now = f.read(card)
    const wants = f.wants(change, was)
    if (sameValue(now, was) || sameValue(now, wants)) continue
    stale.push({ label: f.label, before: f.show(was), now: f.show(now), wants: f.show(wants) })
  }
  // Linia: „było” to stara linia; nie ma jej, a nowej też nie ma → ktoś ją zmienił.
  const has = (line: string) => lines.some((l) => l.trim() === line)
  for (const r of change.replaceLines ?? []) {
    if (has(r.old) || (r.new ? has(r.new) : true)) continue
    stale.push({ label: 'linia', before: r.old, now: 'linii już nie ma', wants: r.new })
  }
  const amount = change.replaceAmount
  if (amount && !card.amounts.some((a) => sameAmount(a, amount.old) || sameAmount(a, amount.new)))
    stale.push({
      label: 'kwota',
      before: formatAmount(amount.old),
      now: card.amounts.map(formatAmount).join(', ') || 'bez kwoty',
      wants: formatAmount(amount.new),
    })
  return stale
}
