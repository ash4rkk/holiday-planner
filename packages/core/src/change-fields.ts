import { formatAmount, sameAmount, withoutAmounts } from './amounts'
import { type Booking, bookingHost } from './booking'
import { CARD_STATUS_LABELS, CARD_TYPE_LABELS, type CardSnapshot } from './cards'
import { changePatch } from './change-patch'
import { formatShortDate } from './dates'
import { type OpeningHours, openingSummary } from './opening'
import type { CardChange } from './proposals'

// Pola karty, które zmienia propozycja AI — jedna tabela dla „było → będzie”, „już zastosowana”
// i nieaktualnej propozycji. Co się zmieni, liczy `changePatch` (razem ze skutkami, np. przyjazd
// przesunięty z odjazdem), więc osoba widzi przed „zastosuj” dokładnie to, co się zapisze.
//
// Nieaktualna propozycja: między propozycją AI a „zastosuj” ktoś zmienił kartę (druga osoba,
// ręczna poprawka). Zmiana pamięta stan „było” (`before`) pól, które zmienia; pole, które ma
// w karcie inną wartość niż „było” i inną niż to, co zapisze zmiana, czyni ją nieaktualną —
// zastosowanie nadpisałoby czyjąś poprawkę. Pole równe temu, co zapisze zmiana, to „zastosowana”.

type Field<T> = {
  label: string
  read: (card: CardSnapshot) => T
  show: (value: T) => string
}

const field = <T>(f: Field<T>) => f

const yesNo = (v: boolean) => (v ? 'tak' : 'nie')

const FIELDS = {
  date: field<string | null>({
    label: 'dzień',
    read: (card) => card.date ?? null,
    show: (d) => (d ? formatShortDate(d) : 'bez dnia'),
  }),
  time: field<string | null>({
    label: 'godzina',
    read: (card) => card.time ?? null,
    show: (t) => t ?? 'bez godziny',
  }),
  durationMin: field<number | null>({
    label: 'czas',
    read: (card) => card.durationMin ?? null,
    show: (m) => (m ? `${m} min` : 'bez czasu'),
  }),
  endDate: field<string | null>({
    label: 'koniec',
    read: (card) => card.endDate ?? null,
    show: (d) => (d ? formatShortDate(d) : '—'),
  }),
  endTime: field<string | null>({
    label: 'przyjazd',
    read: (card) => card.endTime ?? null,
    show: (t) => t ?? 'bez przyjazdu',
  }),
  destination: field<string | null>({
    label: 'cel',
    read: (card) => card.destination?.name ?? null,
    show: (n) => n ?? 'bez celu',
  }),
  type: field<CardSnapshot['type']>({
    label: 'typ',
    read: (card) => card.type,
    show: (t) => CARD_TYPE_LABELS[t],
  }),
  pinned: field<boolean>({
    label: 'przypięta',
    read: (card) => Boolean(card.pinned),
    show: yesNo,
  }),
  status: field<CardSnapshot['status'] | null>({
    label: 'status',
    read: (card) => card.status ?? null,
    show: (s) => (s ? CARD_STATUS_LABELS[s] : 'bez statusu'),
  }),
  location: field<string | null>({
    label: 'miejsce',
    read: (card) => card.location?.name ?? null,
    show: (n) => n ?? '—',
  }),
  title: field<string>({
    label: 'tytuł',
    read: (card) => withoutAmounts(card.title),
    show: (t) => t || 'bez tytułu',
  }),
  skipped: field<boolean>({
    label: 'pominięta',
    read: (card) => Boolean(card.skipped),
    show: yesNo,
  }),
  opening: field<OpeningHours | null>({
    label: 'godziny',
    read: (card) => card.opening ?? null,
    show: (o) => (o ? openingSummary(o) : '—'),
  }),
  booking: field<Booking | null>({
    label: 'bilety',
    read: (card) => card.booking ?? null,
    show: (b) =>
      b
        ? [
            b.required ? 'potrzebne' : 'niepotrzebne',
            b.by && `do ${formatShortDate(b.by)}`,
            bookingHost(b),
          ]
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

const isField = (key: string): key is FieldKey => Object.hasOwn(FIELDS, key)
const fieldOf = (key: FieldKey) => FIELDS[key] as Field<unknown>

/** Pola, które zmiana zapisze w karcie `card`, i karta po zmianie (tylko pola, bez treści). */
function changeEffect(change: CardChange, card: CardSnapshot) {
  const patch = changePatch(change, card)
  const keys = [...Object.keys(patch), ...(change.title ? ['title'] : [])].filter(isField)
  const after: CardSnapshot = { ...card, ...patch, ...(change.title && { title: change.title }) }
  return { keys, after }
}

/** Bieżące wartości pól, które zmiana zmienia — zapisywane przy normalizacji propozycji. */
export function changeBefore(change: CardChange, card: CardSnapshot): ChangeBefore {
  const { keys } = changeEffect(change, card)
  return Object.fromEntries(keys.map((key) => [key, fieldOf(key).read(card)])) as ChangeBefore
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
 * zmienione dokładnie na to, co zapisze zmiana, nie liczy się — to zmiana zastosowana ręcznie.
 * Stare zapisane zmiany bez `before` są zawsze aktualne. `lines` to pełna treść karty (`cardLines`).
 */
export function changeStale(change: CardChange, card: CardSnapshot, lines: string[]): StaleField[] {
  const before = change.before as Record<string, unknown> | undefined
  if (!before) return []
  const { keys, after } = changeEffect(change, card)
  const stale: StaleField[] = []
  for (const key of Object.keys(before).filter(isField)) {
    const f = fieldOf(key)
    const was = before[key]
    const now = f.read(card)
    const wants = keys.includes(key) ? f.read(after) : now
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

/**
 * Czy karta ma już wszystko ze zmiany (zastosowana albo zmieniona ręcznie). `lines` to pełna treść
 * karty (`cardLines`) — dopisek bywa na końcu długiej treści, poza uciętym `preview`. Zmiana bez
 * żadnego sprawdzalnego pola nie jest „już w karcie”.
 */
export function changeApplied(change: CardChange, card: CardSnapshot, lines: string[]): boolean {
  const { keys, after } = changeEffect(change, card)
  const text = lines.join('\n')
  return (
    keys.every((key) => sameValue(fieldOf(key).read(card), fieldOf(key).read(after))) &&
    (!change.appendText ||
      change.appendText
        .split('\n')
        .filter((l) => l.trim())
        .every((l) => text.includes(l.trim()))) &&
    (!change.amount || card.amounts.length > 0) &&
    (!change.replaceAmount ||
      card.amounts.some((a) => sameAmount(a, (change.replaceAmount as { new: typeof a }).new))) &&
    (change.replaceLines ?? []).every((r) =>
      r.new ? lines.some((l) => l.trim() === r.new) : !lines.some((l) => l.trim() === r.old),
    )
  )
}

/** Wiersz „było → będzie”. `key` mówi, czego dotyczy (etykiety się powtarzają). */
export type ChangeRow = {
  key: FieldKey | 'line' | 'amount' | 'append'
  label: string
  /** Pusto: nic nie było (dopisek, nowa kwota). */
  before: string
  after: string
}

/**
 * Wiersze „było → będzie” zmiany: pola karty razem ze skutkami (przesunięty przyjazd, koniec
 * noclegu, cel znikający przy zmianie typu) i zmiany treści. Pole, które się nie zmieni, pomijamy.
 */
export function changeRows(change: CardChange, card: CardSnapshot): ChangeRow[] {
  const { keys, after } = changeEffect(change, card)
  const rows: ChangeRow[] = []
  for (const key of Object.keys(FIELDS) as FieldKey[]) {
    if (!keys.includes(key)) continue
    const f = fieldOf(key)
    const was = f.read(card)
    const next = f.read(after)
    if (sameValue(was, next)) continue
    rows.push({ key, label: f.label, before: f.show(was), after: shownAfter(key, change, after) })
  }
  for (const line of change.replaceLines ?? [])
    rows.push({ key: 'line', label: 'linia', before: line.old, after: line.new || 'usunięta' })
  if (change.replaceAmount)
    rows.push({
      key: 'amount',
      label: 'kwota',
      before: formatAmount(change.replaceAmount.old),
      after: formatAmount(change.replaceAmount.new),
    })
  if (change.amount)
    rows.push({ key: 'amount', label: 'kwota', before: '', after: formatAmount(change.amount) })
  if (change.appendText)
    rows.push({ key: 'append', label: 'dopisek', before: '', after: change.appendText })
  return rows
}

/** „Będzie” pola: jak w tabeli, z kilkoma dokładniejszymi napisami. */
function shownAfter(key: FieldKey, change: CardChange, after: CardSnapshot): string {
  if (key === 'date' && change.toIdeas) return 'do pomysłów'
  if (key === 'location' && after.location?.address)
    return [after.location.name, after.location.address].join(' · ')
  if (key === 'skipped' && !after.skipped) return 'nie — wraca do planu'
  return fieldOf(key).show(fieldOf(key).read(after))
}
