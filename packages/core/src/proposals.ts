import type * as Y from 'yjs'
import {
  type Amount,
  amountSpans,
  formatAmount,
  parseAmounts,
  sameAmount,
  withoutAmounts,
} from './amounts'
import { attachmentsOf, readAttachments } from './attachments'
import { type Booking, parseBooking } from './booking'
import {
  CARD_TYPES,
  type CardLocation,
  type CardSnapshot,
  type CardStatus,
  type CardType,
  type EditableCardFields,
} from './cards'
import { type ChangeBefore, changeBefore } from './change-stale'
import { addDays, daysBetween, isIsoDate, isIsoTime } from './dates'
import { type OpeningHours, parseOpening, parseSpans } from './opening'
import {
  appendCardText,
  cardLines,
  cardsOf,
  contentOf,
  fragmentLines,
  readCard,
  readCards,
  replaceCardLine,
  trashCard,
  updateCard,
} from './trip-doc'

// Karty proponowane przez AI w czacie. Model nic nie zmienia sam: propozycja trafia do okienka
// czatu, a kartę tworzy dopiero zatwierdzenie w przeglądarce.

export type CardProposal = {
  type: CardType
  title: string
  date?: string
  time?: string
  /** Transport: godzina przyjazdu (czas lokalny celu). */
  endTime?: string
  /** Nocleg: dzień wymeldowania; nocny przejazd: dzień przyjazdu. W datach wyjazdu, nie przed `date`. */
  endDate?: string
  durationMin?: number
  place?: string
  /** Transport: stacja lub lotnisko przyjazdu z miastem (do geokodowania). */
  destinationName?: string
  destination?: CardLocation
  /** Pełny adres (ulica, miasto) — trafia do pola adresu karty i do geokodowania. */
  address?: string
  location?: CardLocation
  /** Kwota, ewentualnie widełkami (`max`) — ceny wstępu zna się często z grubsza. */
  amount?: Amount
  /** 1–2 zdania o miejscu: czym jest i dlaczego warto. */
  description?: string
  /** Praktyczne uwagi (wejście, kolejki, ubiór) — osobno od opisu. */
  notes?: string
  /** Oficjalna strona kupna biletów lub rezerwacji. */
  ticketsUrl?: string
  /** Trzeba kupić bilet albo zarezerwować — karta dostaje status „do rezerwacji”. */
  booking?: boolean
  /** Do kiedy kupić bilet albo zarezerwować (YYYY-MM-DD). */
  bookingBy?: string
  /** Zamiennik istniejącej karty (np. plan B na deszcz) — dodawany jako jej wariant. */
  variantOf?: string
}

/** Tylko adresy http(s); inne (javascript:, data:) odrzucamy. */
export function safeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
  } catch {
    return undefined
  }
}

/** Kwota z dolnej i (opcjonalnie) górnej granicy; równe albo odwrócone granice to zwykła kwota. */
function amountOf(value: number, upper: number, currency: string): Amount {
  const low = round2(value)
  const high = Number.isFinite(upper) && upper > 0 ? round2(upper) : undefined
  if (high === undefined || high === low) return { value: low, currency }
  return { value: Math.min(low, high), currency, max: Math.max(low, high) }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Kwota jako składnia karty: `/+3000-4000 HUF`, `/+20 EUR/os` (złotówki bez kodu waluty). */
export function amountSyntax(a: Amount): string {
  const num = (n: number) => String(n).replace('.', ',')
  const range = a.max !== undefined && a.max > a.value ? `-${num(a.max)}` : ''
  return `/+${num(a.value)}${range}${a.currency === 'PLN' ? '' : ` ${a.currency}`}${a.perPerson ? '/os' : ''}`
}

const MAX_PROPOSALS = 8

/**
 * Pole odrzucone przy normalizacji: wraca do modelu w wyniku narzędzia (osoba tego nie widzi), żeby
 * poprawił się w następnej rundzie albo powiedział prawdę zamiast opisywać zmianę, której nie ma.
 * `index` liczy od zera w liście z wejścia narzędzia; `field` pusty = cały element.
 */
export type Rejection = { index: number; field: string; reason: string }

type Trip = { startDate?: string | null; endDate?: string | null }
type Fail = (field: string, reason: string) => void

const REASON = {
  card: 'nie ma takiej karty',
  date: 'data w formacie RRRR-MM-DD',
  time: 'godzina w formacie HH:MM',
  duration: 'czas trwania w minutach, od 1 do 1440',
  amount: 'kwota większa od zera',
  currency: 'waluta jako trzyliterowy kod ISO, np. EUR',
  url: 'link tylko http(s)',
  amountInText: 'kwota tylko w polu amount — składnię /+ usunięto z tekstu',
  tooMany: 'najwyżej 8 naraz — ta pominięta',
}

const outsideTrip = (trip: Trip) =>
  `data poza wyjazdem (${trip.startDate} – ${trip.endDate ?? trip.startDate})`

/** Model przysyła null (albo pusty tekst) za „bez zmiany” — to nie jest błąd. */
const given = (value: unknown) => value !== undefined && value !== null && value !== ''

/** Tekst bez składni kwot; gdy jakaś była, odrzucenie z powodem (kwota idzie tylko polem). */
function cleanText(value: unknown, max: number, field: string, fail: Fail): string {
  if (typeof value !== 'string') return ''
  const out = withoutAmounts(value)
  if (out !== value.replace(/\s{2,}/g, ' ').trim()) fail(field, REASON.amountInText)
  return out.trim().slice(0, max)
}

function durationOf(value: unknown, fail: Fail): number | undefined {
  if (!given(value)) return undefined
  const minutes = Number(value)
  if (minutes > 0 && minutes <= 1440) return Math.round(minutes)
  fail('duration_min', REASON.duration)
  return undefined
}

/** Kwota z pól `amount`, `amount_max`, `currency`, `per_person` (brak waluty = PLN). */
function amountInput(c: Record<string, unknown>, fail: Fail): Amount | undefined {
  if (!given(c.amount)) return undefined
  const value = Number(c.amount)
  if (!(value > 0)) {
    fail('amount', REASON.amount)
    return undefined
  }
  const currency =
    typeof c.currency === 'string' && c.currency.trim() ? c.currency.trim().toUpperCase() : 'PLN'
  if (!/^[A-Z]{3}$/.test(currency)) {
    fail('currency', REASON.currency)
    return undefined
  }
  const amount = amountOf(value, Number(c.amount_max), currency)
  return c.per_person === true ? { ...amount, perPerson: true } : amount
}

function urlOf(value: unknown, field: string, fail: Fail): string | undefined {
  if (!given(value)) return undefined
  const url = safeUrl(value)
  if (!url) fail(field, REASON.url)
  return url
}

/** Lista z wejścia narzędzia przycięta do limitu; nadmiarowe elementy jako odrzucone. */
function listOf(raw: unknown, max: number, rejected: Rejection[]): unknown[] {
  if (!Array.isArray(raw)) return []
  for (let index = max; index < raw.length; index++)
    rejected.push({ index, field: '', reason: REASON.tooMany })
  return raw.slice(0, max)
}

/**
 * Model trzyma się schematu, ale format pól sprawdzamy sami — zły format = puste pole i powód
 * w `rejected`. Składnia kwot w tekście weszłaby do sum, więc kwota jest tylko w polu `amount`.
 * Data spoza wyjazdu to pomysł bez terminu, a nie karta w dniu, którego nie ma w planie.
 */
export function normalizeProposals(
  input: unknown,
  trip: Trip = {},
): { cards: CardProposal[]; rejected: Rejection[] } {
  const rejected: Rejection[] = []
  const list = listOf((input as { cards?: unknown } | null)?.cards, MAX_PROPOSALS, rejected)
  const cards = list.flatMap((item, index): CardProposal[] => {
    const fail: Fail = (field, reason) => rejected.push({ index, field, reason })
    const c = (item ?? {}) as Record<string, unknown>
    const title = cleanText(c.title, 120, 'title', fail)
    if (!title) {
      fail('title', 'brak tytułu')
      return []
    }
    const type = CARD_TYPES.find((t) => t === c.type) ?? 'note'
    if (given(c.type) && type !== c.type) fail('type', 'typ spoza listy — karta będzie notatką')
    const place = typeof c.place === 'string' ? c.place.trim().slice(0, 200) : ''
    const transport = type === 'transport'
    const destinationName =
      transport && typeof c.destination === 'string' ? c.destination.trim().slice(0, 200) : ''
    if (!transport && given(c.destination)) fail('destination', 'cel tylko dla transportu')
    const address = typeof c.address === 'string' ? c.address.trim().slice(0, 300) : ''
    const description = cleanText(c.description, 500, 'description', fail)
    const notes = cleanText(c.notes, 1000, 'notes', fail)
    const ticketsUrl = urlOf(c.tickets_url, 'tickets_url', fail)
    const duration = durationOf(c.duration_min, fail)
    const amount = amountInput(c, fail)

    let date: string | undefined
    if (isIsoDate(c.date)) {
      if (inTrip(c.date, trip)) date = c.date
      else fail('date', `${outsideTrip(trip)} — karta będzie pomysłem bez dnia`)
    } else if (given(c.date)) fail('date', REASON.date)
    let time: string | undefined
    if (isIsoTime(c.time)) {
      if (date) time = c.time
      else fail('time', 'godzina bez dnia — pomysł nie ma godziny')
    } else if (given(c.time)) fail('time', REASON.time)
    let endTime: string | undefined
    if (given(c.end_time)) {
      if (!isIsoTime(c.end_time)) fail('end_time', REASON.time)
      else if (transport && time) endTime = c.end_time
      else fail('end_time', 'przyjazd tylko dla transportu z dniem i godziną odjazdu')
    }
    let endDate: string | undefined
    if (given(c.end_date)) {
      if (!isIsoDate(c.end_date)) fail('end_date', REASON.date)
      else if (type !== 'stay' && !transport)
        fail('end_date', 'koniec tylko dla noclegu i przejazdu')
      else if (!date) fail('end_date', 'koniec bez dnia początku')
      else if (c.end_date < date) fail('end_date', 'koniec przed początkiem')
      else if (!inTrip(c.end_date, trip)) fail('end_date', outsideTrip(trip))
      else endDate = c.end_date
    }
    let bookingBy: string | undefined
    if (given(c.booking_by)) {
      if (isIsoDate(c.booking_by)) bookingBy = c.booking_by
      else fail('booking_by', REASON.date)
    }
    let variantOf: string | undefined
    if (given(c.variant_of)) {
      if (typeof c.variant_of === 'string' && /^[\w-]{4,40}$/.test(c.variant_of))
        variantOf = c.variant_of
      else fail('variant_of', REASON.card)
    }
    return [
      {
        type,
        title,
        ...(date && { date }),
        ...(time && { time }),
        ...(endTime && { endTime }),
        ...(endDate && { endDate }),
        ...(duration && { durationMin: duration }),
        ...(place && { place }),
        ...(destinationName && { destinationName }),
        ...(amount && { amount }),
        ...(address && { address }),
        ...(description && { description }),
        ...(notes && { notes }),
        ...(ticketsUrl && { ticketsUrl }),
        ...(c.needs_booking === true && { booking: true }),
        ...(bookingBy && { bookingBy }),
        ...(variantOf && { variantOf }),
      },
    ]
  })
  return { cards, rejected }
}

/**
 * Odrzucenia jako tekst do wyniku narzędzia: „zmiana 2, pole amount: karta ma już kwotę”. Numery
 * od 1, jak model liczy elementy swojej listy. Pusto, gdy nic nie odpadło.
 */
export function rejectionsNote(noun: string, rejected: Rejection[]): string {
  if (!rejected.length) return ''
  return [
    'Odrzucone (osoba ich nie widzi — nie opisuj ich jako propozycji):',
    ...rejected.map(
      (r) => `- ${noun} ${r.index + 1}${r.field ? `, pole ${r.field}` : ''}: ${r.reason}`,
    ),
  ].join('\n')
}

function inTrip(date: string, trip: { startDate?: string | null; endDate?: string | null }) {
  if (!trip.startDate) return true
  return date >= trip.startDate && date <= (trip.endDate ?? trip.startDate)
}

/**
 * Pola nowej karty z propozycji (do `createCard`, treść osobno z `proposalText`). Do pomysłów bez
 * dnia, godzin i końca; rezerwacja zostaje w obu przypadkach — z kasą i terminem, więc karta od razu
 * ma przycisk do biletów i przypomnienie przed terminem.
 */
export function proposalCardInit(
  card: CardProposal,
  target: 'idea' | 'plan',
  now = new Date(),
): { type: CardType } & Partial<EditableCardFields> {
  const { type, date, time, endTime, durationMin, location, destination, address } = card
  const planned = target === 'plan'
  // Starsze propozycje (sprzed `end_date`): przyjazd „przed” odjazdem to nocny przejazd.
  const endDate =
    card.endDate ?? (date && time && endTime && endTime < time ? addDays(date, 1) : undefined)
  const booking: Booking | undefined = card.booking
    ? {
        required: true,
        ...(card.ticketsUrl && { url: card.ticketsUrl }),
        ...(card.bookingBy && { by: card.bookingBy }),
        checkedAt: now.toISOString(),
      }
    : undefined
  return {
    type,
    ...(planned && date && { date }),
    ...(planned && date && time && { time }),
    ...(planned && date && time && endTime && { endTime }),
    ...(planned && date && endDate && { endDate }),
    ...(durationMin && !endTime && { durationMin }),
    ...(destination && { destination }),
    // Starsze propozycje (sprzed pola adresu) mają adres tylko w polu propozycji.
    ...(location && { location: { ...location, ...(address && { address }) } }),
    ...(booking && { booking, status: 'missing' as const }),
  }
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Istniejąca karta z tym samym tytułem albo miejscem; wielkość liter i ogonki się nie liczą. */
export function matchingCard(p: CardProposal, cards: CardSnapshot[]): CardSnapshot | undefined {
  const title = plain(p.title)
  const place = plain(p.location?.name ?? p.place ?? '')
  return cards.find(
    (c) =>
      !c.deletedAt &&
      (plain(c.title) === title || (place !== '' && plain(c.location?.name ?? '') === place)),
  )
}

/**
 * Treść karty: tytuł, opis miejsca, osobno praktyczne uwagi, link do biletów i kwota w składni /+.
 */
export function proposalText(p: CardProposal): string {
  const amount = p.amount && amountSyntax(p.amount)
  return [
    p.title,
    p.description,
    p.notes && `uwagi: ${p.notes}`,
    p.ticketsUrl && `bilety: ${p.ticketsUrl}`,
    amount,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Decyzja przy propozycji karty (`idea`, `plan`, `skipped`) albo zmianie (`applied`, `skipped`). */
export type ProposalDecision = 'idea' | 'plan' | 'applied' | 'skipped'
export const PROPOSAL_DECISIONS: readonly ProposalDecision[] = [
  'idea',
  'plan',
  'applied',
  'skipped',
]

/**
 * Krótki opis tego, co odpowiedź zaproponowała — dopisywany do historii dla modelu, żeby przy
 * następnym pytaniu wiedział, o których kartach mowa („dodaj tę drugą”).
 */
export function proposalsSummary(cards: CardProposal[], changes: CardChange[]): string {
  const lines = [
    ...cards.map(
      (c, i) =>
        `${i + 1}. ${c.title}${c.date ? ` (${c.date}${c.time ? ` ${c.time}` : ''})` : ''}${c.place ? ` · ${c.place}` : ''}`,
    ),
    ...changes.map((c) => `zmiana karty ${c.cardId}: ${c.reason ?? ''}`.trim()),
  ]
  return lines.length ? `[pokazane propozycje — czekają na decyzję osoby]\n${lines.join('\n')}` : ''
}

const DECISION_TEXT: Record<ProposalDecision, string> = {
  idea: 'dodana do pomysłów',
  plan: 'dodana do planu',
  applied: 'zastosowana',
  skipped: 'pominięta',
}

/**
 * Co osoby zrobiły z propozycjami odpowiedzi — dokładane do historii dla modelu. Zapisany opis
 * propozycji mówi „czekają na decyzję” na zawsze, więc bez tego model nie wiedział, że coś już
 * pominięto, i proponował to samo drugi raz. Numeracja kart jak w `proposalsSummary`.
 */
export function decisionsNote(
  cards: CardProposal[],
  changes: CardChange[],
  decisions: Record<string, ProposalDecision>,
): string {
  const lines = [
    ...cards.flatMap((c, i) => {
      const d = decisions[`p${i}`]
      return d ? [`${i + 1}. ${c.title}: ${DECISION_TEXT[d]}`] : []
    }),
    ...changes.flatMap((c, i) => {
      const d = decisions[`c${i}`]
      return d ? [`zmiana karty ${c.cardId}: ${DECISION_TEXT[d]}`] : []
    }),
  ]
  return lines.length ? `[decyzje osób przy tych propozycjach]\n${lines.join('\n')}` : ''
}

// ---------- zmiany istniejących kart (też tylko po zatwierdzeniu) ----------

export type CardChange = {
  cardId: string
  /** Krótko, dlaczego ta zmiana. */
  reason?: string
  date?: string
  /** null = usuń godzinę. */
  time?: string | null
  /** null = usuń czas trwania. */
  durationMin?: number | null
  /** null = usuń status. */
  status?: CardStatus | null
  place?: string
  address?: string
  location?: CardLocation
  /** Dopisek na końcu treści karty (np. link do biletów). */
  appendText?: string
  /** Kwota do dopisania (karta jeszcze żadnej nie ma); może być widełkami. */
  amount?: Amount
  /** Zdjęcie z dnia: karta wraca do pomysłów (bez daty i godziny). */
  toIdeas?: boolean
  /** Pominięcie (`true`): zostaje w dniu, ale przekreślona i bez sum; `false` przywraca. */
  skip?: boolean
  /** Godziny otwarcia sprawdzone w sieci. */
  opening?: OpeningHours
  /** Bilet albo rezerwacja: czy trzeba, gdzie i do kiedy. */
  booking?: Booking
  /** Podmiana jednej kwoty w treści: stara wskazana wartością, walutą i „na osobę”. */
  replaceAmount?: { old: Amount; new: Amount }
  /** Nowy tytuł: podmienia pierwszą niepustą linię treści (kwota z tej linii zostaje). */
  title?: string
  /** Podmiana linii treści dopasowanej słowo w słowo; pusty `new` usuwa linię. */
  replaceLines?: { old: string; new: string }[]
  /** Koniec (nocleg, przejazd przez noc). */
  endDate?: string
  /** Transport: godzina przyjazdu. */
  endTime?: string
  /** Transport: cel z miastem (geokodowany w trasie czatu do `destination`). */
  destinationName?: string
  destination?: CardLocation
  /** Nowy typ; z transportu na inny znika przyjazd, koniec z przyjazdu i cel. */
  type?: CardType
  pinned?: boolean
  /**
   * Stan „było” zmienianych pól z chwili propozycji (`changeStale` wykrywa po nim ręczne poprawki).
   * Stare zapisane zmiany go nie mają.
   */
  before?: ChangeBefore
}

const MAX_CHANGES = 8
const STATUS_INPUT: Record<string, CardStatus | null> = {
  missing: 'missing',
  booked: 'booked',
  none: null,
}

/**
 * Zmiany tylko dla istniejących, niewyrzuconych kart; zmiana bez żadnego pola odpada. Każde
 * odrzucone pole (zły format, data poza wyjazdem, druga kwota) ma powód w `rejected`.
 */
export function normalizeChanges(
  input: unknown,
  cards: CardSnapshot[],
  trip: Trip = {},
  /** `lines` — pełna treść karty (`cardLines`), do dopasowania linii przy `replace_line`. */
  { now = new Date(), lines = () => [] }: { now?: Date; lines?: (id: string) => string[] } = {},
): { changes: CardChange[]; rejected: Rejection[] } {
  const rejected: Rejection[] = []
  const list = listOf((input as { changes?: unknown } | null)?.changes, MAX_CHANGES, rejected)
  const live = new Map(cards.filter((c) => !c.deletedAt).map((c) => [c.id, c]))
  const changes = list.flatMap((item, index): CardChange[] => {
    const fail: Fail = (field, reason) => rejected.push({ index, field, reason })
    const c = (item ?? {}) as Record<string, unknown>
    const cardId = typeof c.card_id === 'string' ? c.card_id.replace(/^card:/, '') : ''
    const card = live.get(cardId)
    if (!card) {
      fail('card_id', REASON.card)
      return []
    }
    // Czas 0 (albo pusty) = usuń; usunąć można tylko to, co jest.
    const clearDuration = c.duration_min === 0 || c.duration_min === ''
    if (clearDuration && !card.durationMin) fail('duration_min', 'karta nie ma czasu trwania')
    const duration = clearDuration ? undefined : durationOf(c.duration_min, fail)
    // Własne klucze: „toString” czy „constructor” dałyby funkcję z Object.prototype jako status.
    const status =
      typeof c.status === 'string' && Object.hasOwn(STATUS_INPUT, c.status)
        ? STATUS_INPUT[c.status]
        : undefined
    if (status === undefined && given(c.status))
      fail('status', 'status tylko missing, booked albo none')
    const place = typeof c.place === 'string' ? c.place.trim().slice(0, 200) : ''
    const address = typeof c.address === 'string' ? c.address.trim().slice(0, 300) : ''
    const appendText = cleanText(c.append_text, 1000, 'append_text', fail)
    let amount: Amount | undefined
    // Karta, która ma już kwotę w treści: drugiej nie dopisujemy, bo sumy liczyłyby obie.
    if (given(c.amount) && card.amounts?.length)
      fail('amount', 'karta ma już kwotę — zmień ją polem replace_amount')
    else amount = amountInput(c, fail)
    const replaceAmount = replaceAmountOf(c.replace_amount, card, fail)
    const title = cleanText(c.title, 120, 'title', fail)
    const replaceLines = replaceLinesOf(c.replace_line, lines(cardId), fail)
    let date: string | undefined
    if (isIsoDate(c.date)) {
      if (card.variantOf)
        fail('date', 'wariant nie ma dnia — zmień kartę główną albo wybierz wariant w aplikacji')
      else if (inTrip(c.date, trip)) date = c.date
      else fail('date', outsideTrip(trip))
    } else if (given(c.date)) fail('date', REASON.date)
    const start = date ?? (c.to_ideas === true ? undefined : card.date)
    const clearTime = c.time === ''
    if (clearTime && !card.time) fail('time', 'karta nie ma godziny')
    let time: string | undefined
    if (isIsoTime(c.time)) {
      if (start) time = c.time
      else fail('time', 'godzina bez dnia — pomysł nie ma godziny')
    } else if (given(c.time)) fail('time', REASON.time)
    const type = CARD_TYPES.find((t) => t === c.type)
    if (!type && given(c.type))
      fail('type', `typ tylko ${CARD_TYPES.join(', ').replace(/, (\w+)$/, ' albo $1')}`)
    const transport = (type ?? card.type) === 'transport'
    const booking = bookingOf(c, card, now, fail)
    let endDate: string | undefined
    if (given(c.end_date)) {
      if (!isIsoDate(c.end_date)) fail('end_date', REASON.date)
      else if (!start) fail('end_date', 'koniec bez dnia — karta jest pomysłem')
      else if (c.end_date < start) fail('end_date', `koniec przed początkiem karty (${start})`)
      else endDate = c.end_date
    }
    let endTime: string | undefined
    if (given(c.end_time)) {
      if (!isIsoTime(c.end_time)) fail('end_time', REASON.time)
      else if (!transport) fail('end_time', 'przyjazd tylko dla transportu')
      else if (!(time ?? (clearTime ? undefined : card.time)))
        fail('end_time', 'przyjazd bez godziny odjazdu')
      else endTime = c.end_time
    }
    let destinationName = ''
    if (given(c.destination)) {
      if (!transport) fail('destination', 'cel tylko dla transportu')
      else if (typeof c.destination === 'string')
        destinationName = c.destination.trim().slice(0, 200)
    }
    const change: CardChange = {
      cardId,
      ...(typeof c.reason === 'string' &&
        c.reason.trim() && { reason: c.reason.trim().slice(0, 300) }),
      ...(date && { date }),
      ...(time && { time }),
      ...(clearTime && card.time && { time: null }),
      ...(duration && { durationMin: duration }),
      ...(clearDuration && card.durationMin && { durationMin: null }),
      ...(status !== undefined && { status }),
      ...(status === undefined &&
        booking?.required &&
        card.status !== 'booked' && { status: 'missing' as const }),
      ...(booking && { booking }),
      ...(place && { place }),
      ...(address && { address }),
      ...(appendText && { appendText }),
      ...(amount && { amount }),
      ...(replaceAmount && { replaceAmount }),
      ...(title && { title }),
      ...(replaceLines.length && { replaceLines }),
      ...(endDate && { endDate }),
      ...(endTime && { endTime }),
      ...(destinationName && { destinationName }),
      ...(c.to_ideas === true && { toIdeas: true }),
      ...(c.skip === true && { skip: true }),
      ...(c.skip === false && card.skipped && { skip: false }),
      ...(type && type !== card.type && { type }),
      ...(typeof c.pinned === 'boolean' && c.pinned !== card.pinned && { pinned: c.pinned }),
    }
    if (c.skip === false && !card.skipped) fail('skip', 'karta nie jest pominięta')
    const fields = Object.keys(change).filter((k) => k !== 'cardId' && k !== 'reason')
    if (fields.length) return [{ ...change, before: changeBefore(change, card) }]
    // Gdy pola odpadły z powodem, ten powód wystarczy; inaczej model nie przysłał niczego.
    if (!rejected.some((r) => r.index === index)) fail('', 'zmiana bez żadnego pola do zmiany')
    return []
  })
  return { changes, rejected }
}

/** Kwota z obiektu `{ value, max, currency, per_person }` (brak waluty = PLN). */
function amountObject(value: unknown, field: string, fail: Fail): Amount | undefined {
  const o = (value ?? {}) as Record<string, unknown>
  const amount = amountInput(
    { amount: o.value ?? '', amount_max: o.max, currency: o.currency, per_person: o.per_person },
    (_f, reason) => fail(field, reason),
  )
  if (!amount && !given(o.value)) fail(field, REASON.amount)
  return amount
}

/**
 * Podmiana kwoty: stara musi być w karcie dokładnie raz (ta sama wartość, widełki, waluta i „na
 * osobę”), inaczej nie wiadomo, którą zmienić.
 */
function replaceAmountOf(
  value: unknown,
  card: CardSnapshot,
  fail: Fail,
): CardChange['replaceAmount'] {
  if (!given(value)) return undefined
  const o = value as Record<string, unknown>
  const old = amountObject(o.old, 'replace_amount', fail)
  const next = amountObject(o.new, 'replace_amount', fail)
  if (!old || !next) return undefined
  const hits = (card.amounts ?? []).filter((a) => sameAmount(a, old)).length
  if (hits === 1) return { old, new: next }
  fail(
    'replace_amount',
    hits
      ? `stara kwota jest w karcie ${hits} razy — wskaż jedną`
      : `nie ma takiej kwoty w karcie (${formatAmount(old)})`,
  )
  return undefined
}

/**
 * Podmiany linii: stara musi być w treści dokładnie raz (po przycięciu spacji). Linii z kwotą nie
 * ruszamy tekstem — kwota zmienia się tylko przez `replace_amount`, inaczej sumy zmieniłyby się bez
 * „było → będzie” dla kwoty.
 */
function replaceLinesOf(
  value: unknown,
  lines: string[],
  fail: Fail,
): { old: string; new: string }[] {
  if (!Array.isArray(value)) return []
  const field = 'replace_line'
  return value.slice(0, MAX_CHANGES).flatMap((item) => {
    const o = (item ?? {}) as Record<string, unknown>
    const old = typeof o.old === 'string' ? o.old.trim() : ''
    const next = typeof o.new === 'string' ? o.new.trim().slice(0, 1000) : ''
    if (!old) {
      fail(field, 'brak starej linii')
      return []
    }
    if (parseAmounts(old).length || parseAmounts(next).length || next.includes('/+')) {
      fail(field, 'linia z kwotą /+ — kwotę zmienia tylko replace_amount')
      return []
    }
    const hits = lines.filter((l) => l.trim() === old).length
    if (hits === 1) return [{ old, new: next }]
    fail(
      field,
      hits
        ? `linia „${old}” jest w karcie ${hits} razy — wskaż jedną`
        : `nie ma takiej linii w karcie: „${old}”`,
    )
    return []
  })
}

/**
 * Rezerwacja ze zmiany: pola jak w `propose_place_check`, ale bez godzin otwarcia (lot, restauracja).
 * Bez `needs_booking` da się tylko uzupełnić rezerwację, którą karta już ma (np. sam link do kasy).
 */
function bookingOf(
  c: Record<string, unknown>,
  card: CardSnapshot,
  now: Date,
  fail: Fail,
): Booking | undefined {
  const any = ['needs_booking', 'tickets_url', 'booking_by', 'booking_note'].some((k) =>
    given(c[k]),
  )
  if (!any) return undefined
  const url = urlOf(c.tickets_url, 'tickets_url', fail)
  if (given(c.booking_by) && !isIsoDate(c.booking_by)) fail('booking_by', REASON.date)
  const required = typeof c.needs_booking === 'boolean' ? c.needs_booking : card.booking?.required
  if (required === undefined) {
    fail('needs_booking', 'rezerwacja wymaga needs_booking (true / false)')
    return undefined
  }
  const parsed = parseBooking({ ...c, needs_booking: required }, now) as Booking
  const kept = typeof c.needs_booking === 'boolean' ? {} : (card.booking ?? {})
  return {
    ...kept,
    ...parsed,
    ...(url && { url }),
    checkedAt: now.toISOString(),
  }
}

/** Linia treści z kwotą `old` podmienioną na `next` albo undefined, gdy nie ma jej dokładnie raz. */
export function lineWithAmount(lines: string[], old: Amount, next: Amount) {
  const hits = lines.flatMap((line) =>
    amountSpans(line)
      .filter((s) => sameAmount(s.amount, old))
      .map((s) => ({
        line,
        next: line.slice(0, s.start) + amountSyntax(next) + line.slice(s.end),
      })),
  )
  return hits.length === 1 ? hits[0] : undefined
}

const MAX_CHECKS = 8

/** Wpis godzin, którego nie da się odczytać (pusty i „zamknięte” to poprawne odpowiedzi). */
function unreadableHours(text: unknown): boolean {
  if (typeof text !== 'string') return false
  const raw = text.trim().toLowerCase()
  return Boolean(raw) && raw !== 'zamknięte' && raw !== 'closed' && !parseSpans(raw).length
}

/**
 * Wejście narzędzia `propose_place_check` → zmiany kart: godziny otwarcia i rezerwacja z tej samej
 * oficjalnej strony. Tylko istniejące karty i tylko to, co dało się odczytać („zwykle 10–18” od
 * modelu nie jest godzinami otwarcia). Gdy bilet jest potrzebny, a karta nie jest zarezerwowana, od
 * razu proponujemy status „do rezerwacji” — osoba widzi to w jednej zmianie.
 */
export function normalizePlaceChecks(
  input: unknown,
  cards: CardSnapshot[],
  now = new Date(),
): { changes: CardChange[]; rejected: Rejection[] } {
  const rejected: Rejection[] = []
  const list = listOf((input as { cards?: unknown } | null)?.cards, MAX_CHECKS, rejected)
  const live = new Map(cards.filter((c) => !c.deletedAt).map((c) => [c.id, c]))
  const changes = list.flatMap((item, index): CardChange[] => {
    const fail: Fail = (field, reason) => rejected.push({ index, field, reason })
    const c = (item ?? {}) as Record<string, unknown>
    const cardId = typeof c.card_id === 'string' ? c.card_id.replace(/^card:/, '') : ''
    const card = live.get(cardId)
    if (!card) {
      fail('card_id', REASON.card)
      return []
    }
    const exceptions = Array.isArray(c.exceptions) ? (c.exceptions as unknown[]) : []
    if (
      (Array.isArray(c.week) && c.week.some(unreadableHours)) ||
      exceptions.some((e) => unreadableHours((e as { hours?: unknown } | null)?.hours))
    )
      fail('week', 'godziny nieczytelne — przedziały HH:MM-HH:MM albo „24h”')
    if (given(c.tickets_url) && !safeUrl(c.tickets_url)) fail('tickets_url', REASON.url)
    if (given(c.booking_by) && !isIsoDate(c.booking_by)) fail('booking_by', REASON.date)
    const opening = parseOpening(c, now)
    const booking = parseBooking(c, now)
    if (!opening && !booking) {
      fail('', 'ani godzin otwarcia, ani rezerwacji')
      return []
    }
    const reason = [opening && 'godziny otwarcia', booking && 'rezerwacja']
      .filter(Boolean)
      .join(' i ')
    return [
      {
        cardId,
        ...(opening && { opening }),
        ...(booking && { booking }),
        ...(booking?.required && card.status !== 'booked' && { status: 'missing' as const }),
        reason: `${reason} ze strony obiektu`,
        before: changeBefore({ cardId, opening, booking }, card),
      },
    ]
  })
  return { changes, rejected }
}

/**
 * Stosuje zatwierdzoną zmianę do dokumentu (w przeglądarce, po „zastosuj”). `false` = nic nie
 * zapisano (nie ma karty albo treść jest innego typu) — wtedy czat musi powiedzieć prawdę zamiast
 * „zastosowano”. Miejsce karty podmieniamy zachowawczo: link do Map i współrzędne zostają, gdy
 * zmiana ich nie przyniosła.
 */
export function applyCardChange(
  doc: Y.Doc,
  change: CardChange,
  cards: CardSnapshot[] = [],
): boolean {
  const patch: Partial<EditableCardFields> = {}
  const map = cardsOf(doc).get(change.cardId) as Y.Map<unknown> | undefined
  if (change.date) {
    patch.date = change.date
    // Nocleg i przejazd przez noc przenosimy w całości: koniec przesuwa się o tyle samo dni,
    // inaczej nocleg 26–28 przeniesiony na 29 kończyłby się przed początkiem.
    const from = map?.get('date')
    const end = map?.get('endDate')
    if (isIsoDate(from) && isIsoDate(end) && !change.toIdeas)
      patch.endDate = addDays(end, daysBetween(from, change.date))
  }
  if (change.time !== undefined) patch.time = change.time ?? undefined
  const current = map && readCard(change.cardId, map)
  const day = change.date ?? current?.date
  if (current?.type === 'transport' && day) {
    if (change.endTime) {
      // Przyjazd przed odjazdem to następny dzień (nocny pociąg); inaczej ten sam.
      const departure = change.time || current.time || '00:00'
      patch.endTime = change.endTime
      patch.endDate = change.endTime < departure ? addDays(day, 1) : undefined
    } else if (change.time && current.time && current.endTime) {
      // Nowy odjazd bez nowego przyjazdu: przejazd trwa tyle samo, więc przyjazd przesuwa się o
      // tyle samo (także przez północ).
      const offset =
        current.date && current.endDate ? daysBetween(current.date, current.endDate) : 0
      const arrival =
        offset * 1440 + clockMin(current.endTime) + clockMin(change.time) - clockMin(current.time)
      const days = Math.floor(arrival / 1440)
      patch.endTime = clockOf(arrival - days * 1440)
      patch.endDate = days > 0 ? addDays(day, days) : undefined
    }
  }
  if (change.type) {
    patch.type = change.type
    // Z transportu na inny typ: przyjazd i cel nie mają już sensu, a koniec wynikał z przyjazdu.
    if (current?.type === 'transport' && change.type !== 'transport') {
      patch.endTime = undefined
      patch.destination = undefined
      if (current.endTime) patch.endDate = undefined
    }
  }
  if (change.pinned !== undefined) patch.pinned = change.pinned
  if (change.endDate) patch.endDate = change.endDate
  const destination =
    change.destination ?? (change.destinationName ? { name: change.destinationName } : undefined)
  if (destination) patch.destination = destination
  if (change.durationMin !== undefined) patch.durationMin = change.durationMin ?? undefined
  if (change.status !== undefined) patch.status = change.status ?? undefined
  if (change.location) {
    const before = cards.find((c) => c.id === change.cardId)?.location
    // Ta sama nazwa (AI dopisało tylko adres): link do Map i współrzędne karty zostają. Inne
    // miejsce: bierzemy je w całości, bo stare współrzędne wskazywałyby nie to, co nazwa.
    const same = before && plain(before.name) === plain(change.location.name)
    patch.location = same
      ? {
          ...(before.mapsUrl && { mapsUrl: before.mapsUrl }),
          ...(before.lat !== undefined && { lat: before.lat, lng: before.lng }),
          ...change.location,
        }
      : change.location
  }
  if (change.toIdeas) {
    patch.date = undefined
    patch.time = undefined
    patch.endDate = undefined
    patch.endTime = undefined
  }
  if (change.skip !== undefined) patch.skipped = change.skip || undefined
  if (change.opening) patch.opening = change.opening
  if (change.booking) patch.booking = change.booking
  const appended = [change.appendText, change.amount && amountSyntax(change.amount)]
    .filter(Boolean)
    .join('\n')
  let ok = true
  doc.transact(() => {
    if (Object.keys(patch).length) ok = updateCard(doc, change.cardId, patch) && ok
    if (change.replaceAmount) {
      const { old, new: next } = change.replaceAmount
      const hit = lineWithAmount(cardLines(doc, change.cardId), old, next)
      ok = Boolean(hit && replaceCardLine(doc, change.cardId, hit.line, hit.next)) && ok
    }
    if (change.title) {
      // Tytuł = pierwsza niepusta linia; jej kwota zostaje (zmienia się tylko polem kwoty).
      const first = cardLines(doc, change.cardId)[0]
      if (first === undefined) ok = appendCardText(doc, change.cardId, change.title) && ok
      else {
        const kept = amountSpans(first).map((s) => first.slice(s.start, s.end))
        ok = replaceCardLine(doc, change.cardId, first, [change.title, ...kept].join(' ')) && ok
      }
    }
    for (const { old, new: next } of change.replaceLines ?? [])
      ok = replaceCardLine(doc, change.cardId, old, next) && ok
    if (appended) ok = appendCardText(doc, change.cardId, appended) && ok
  })
  return ok
}

const clockMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const clockOf = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/**
 * Czy karta ma już wszystko ze zmiany (zastosowana albo zmieniona ręcznie). `lines` to pełna treść
 * karty (`cardLines`) — dopisek bywa na końcu długiej treści, poza uciętym `preview`. Zmiana bez
 * żadnego sprawdzalnego pola nie jest „już w karcie”.
 */
export function changeApplied(change: CardChange, card: CardSnapshot, lines: string[]): boolean {
  const text = lines.join('\n')
  return (
    (!change.date || card.date === change.date) &&
    (change.time === undefined || (card.time ?? null) === change.time) &&
    (change.durationMin === undefined || (card.durationMin ?? null) === change.durationMin) &&
    (!change.type || card.type === change.type) &&
    (change.pinned === undefined || card.pinned === change.pinned) &&
    (change.status === undefined || (card.status ?? null) === change.status) &&
    (!change.location || card.location?.name === change.location.name) &&
    (!change.appendText ||
      change.appendText
        .split('\n')
        .filter((l) => l.trim())
        .every((l) => text.includes(l.trim()))) &&
    (!change.amount || Boolean(card.amounts?.length)) &&
    (!change.replaceAmount ||
      card.amounts.some((a) => sameAmount(a, (change.replaceAmount as { new: Amount }).new))) &&
    (!change.opening || card.opening?.checkedAt === change.opening.checkedAt) &&
    (!change.booking || card.booking?.checkedAt === change.booking.checkedAt) &&
    (!change.title || withoutAmounts(card.title) === change.title) &&
    (change.replaceLines ?? []).every((r) =>
      r.new ? lines.some((l) => l.trim() === r.new) : !lines.some((l) => l.trim() === r.old),
    ) &&
    (!change.endDate || card.endDate === change.endDate) &&
    (!change.endTime || card.endTime === change.endTime) &&
    (!(change.destination ?? change.destinationName) ||
      card.destination?.name === (change.destination?.name ?? change.destinationName)) &&
    (!change.toIdeas || !card.date) &&
    (change.skip === undefined || Boolean(card.skipped) === change.skip)
  )
}

// ---------- duplikaty kart ----------

/**
 * Druga karta o tym samym tytule albo miejscu (ogonki i wielkość liter się nie liczą). Zdarza się,
 * gdy to samo miejsce przyjdzie dwa razy z Map Google: jedna karta ma opis i godziny, druga stoi
 * w planie pusta.
 */
export function duplicateOf(card: CardSnapshot, cards: CardSnapshot[]): CardSnapshot | undefined {
  const title = plain(card.title)
  const place = plain(card.location?.name ?? '')
  return cards.find(
    (c) =>
      c.id !== card.id &&
      !c.deletedAt &&
      !c.variantOf &&
      ((title !== '' && plain(c.title) === title) ||
        (place !== '' && plain(c.location?.name ?? '') === place)),
  )
}

/**
 * Scala `drop` w `keep`: dopisuje linie treści, których w `keep` nie ma, uzupełnia puste pola
 * (miejsce, godziny otwarcia, status, czas trwania), przenosi załączniki, a `drop` idzie do kosza.
 * Planu nie rusza — dzień i godzina zostają te z karty, która zostaje.
 */
export function mergeCards(doc: Y.Doc, keepId: string, dropId: string, now = new Date()): boolean {
  const cards = readCards(doc)
  const keep = cards.find((c) => c.id === keepId)
  const drop = cards.find((c) => c.id === dropId)
  if (!keep || !drop || keepId === dropId) return false
  const map = cardsOf(doc)
  const keepLines = fragmentLines(contentOf(map.get(keepId) as Y.Map<unknown>)).map((l) => plain(l))
  const extra = fragmentLines(contentOf(map.get(dropId) as Y.Map<unknown>))
    .slice(1) // tytuł drugiej karty nie jest treścią
    .filter((line) => line.trim() && !keepLines.includes(plain(line)))
  doc.transact(() => {
    const patch: Partial<EditableCardFields> = {}
    if (!keep.location?.name && drop.location?.name) patch.location = drop.location
    if (!keep.opening && drop.opening) patch.opening = drop.opening
    if (!keep.status && drop.status) patch.status = drop.status
    if (!keep.durationMin && drop.durationMin) patch.durationMin = drop.durationMin
    if (Object.keys(patch).length) updateCard(doc, keepId, patch, now)
    if (extra.length) appendCardText(doc, keepId, extra.join('\n'), now)
    for (const file of readAttachments(doc)) {
      if (file.cardId !== dropId) continue
      const entry = attachmentsOf(doc).get(file.id)
      entry?.set('cardId', keepId)
    }
    trashCard(doc, dropId, now)
  })
  return true
}
