import type * as Y from 'yjs'
import { type Amount, formatAmount, withoutAmounts } from './amounts'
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
import { addDays, daysBetween, isIsoDate, isIsoTime } from './dates'
import { type OpeningHours, parseOpening } from './opening'
import {
  appendCardText,
  cardsOf,
  contentOf,
  fragmentLines,
  readCards,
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

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? withoutAmounts(value).trim().slice(0, max) : ''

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
 * Model trzyma się schematu, ale format pól sprawdzamy sami — zły format = puste pole. Składnia kwot
 * w tekście weszłaby do sum, więc kwota jest tylko w polu `amount`. Data spoza wyjazdu to pomysł bez
 * terminu, a nie karta w dniu, którego nie ma w planie.
 */
export function normalizeProposals(
  input: unknown,
  trip: { startDate?: string | null; endDate?: string | null } = {},
): CardProposal[] {
  const raw = (input as { cards?: unknown } | null)?.cards
  if (!Array.isArray(raw)) return []
  return raw.slice(0, MAX_PROPOSALS).flatMap((item): CardProposal[] => {
    const c = (item ?? {}) as Record<string, unknown>
    const title = typeof c.title === 'string' ? withoutAmounts(c.title).slice(0, 120) : ''
    if (!title) return []
    const type = CARD_TYPES.find((t) => t === c.type) ?? 'note'
    const duration = Number(c.duration_min)
    const value = Number(c.amount)
    const upper = Number(c.amount_max)
    const currency = typeof c.currency === 'string' ? c.currency.trim().toUpperCase() : 'PLN'
    const place = typeof c.place === 'string' ? c.place.trim().slice(0, 200) : ''
    const destinationName =
      type === 'transport' && typeof c.destination === 'string'
        ? c.destination.trim().slice(0, 200)
        : ''
    const address = typeof c.address === 'string' ? c.address.trim().slice(0, 300) : ''
    const description = text(c.description, 500)
    const notes = text(c.notes, 1000)
    const ticketsUrl = safeUrl(c.tickets_url)
    const dated = isIsoDate(c.date) && inTrip(c.date, trip)
    return [
      {
        type,
        title,
        ...(dated && { date: c.date as string }),
        ...(dated && isIsoTime(c.time) && { time: c.time }),
        ...(dated &&
          type === 'transport' &&
          isIsoTime(c.time) &&
          isIsoTime(c.end_time) && { endTime: c.end_time }),
        ...(duration > 0 && duration <= 1440 && { durationMin: Math.round(duration) }),
        ...(place && { place }),
        ...(destinationName && { destinationName }),
        ...(value > 0 &&
          /^[A-Z]{3}$/.test(currency) && { amount: amountOf(value, upper, currency) }),
        ...(address && { address }),
        ...(description && { description }),
        ...(notes && { notes }),
        ...(ticketsUrl && { ticketsUrl }),
        ...(c.needs_booking === true && { booking: true }),
        ...(typeof c.variant_of === 'string' &&
          /^[\w-]{4,40}$/.test(c.variant_of) && { variantOf: c.variant_of }),
      },
    ]
  })
}

function inTrip(date: string, trip: { startDate?: string | null; endDate?: string | null }) {
  if (!trip.startDate) return true
  return date >= trip.startDate && date <= (trip.endDate ?? trip.startDate)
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
  time?: string
  durationMin?: number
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
  /** Pominięcie: zostaje w dniu, ale przekreślona i bez sum ani dojazdów. */
  skip?: boolean
  /** Godziny otwarcia sprawdzone w sieci. */
  opening?: OpeningHours
  /** Bilet albo rezerwacja: czy trzeba, gdzie i do kiedy. */
  booking?: Booking
}

const MAX_CHANGES = 8
const STATUS_INPUT: Record<string, CardStatus | null> = {
  missing: 'missing',
  booked: 'booked',
  none: null,
}

/** Zmiany tylko dla istniejących, niewyrzuconych kart; zmiana bez żadnego pola odpada. */
export function normalizeChanges(
  input: unknown,
  cards: CardSnapshot[],
  trip: { startDate?: string | null; endDate?: string | null } = {},
): CardChange[] {
  const raw = (input as { changes?: unknown } | null)?.changes
  if (!Array.isArray(raw)) return []
  const live = new Set(cards.filter((c) => !c.deletedAt).map((c) => c.id))
  // Karta, która ma już kwotę w treści: drugiej nie dopisujemy, bo sumy liczyłyby obie.
  const withAmount = new Set(cards.filter((c) => c.amounts?.length).map((c) => c.id))
  return raw.slice(0, MAX_CHANGES).flatMap((item): CardChange[] => {
    const c = (item ?? {}) as Record<string, unknown>
    const cardId = typeof c.card_id === 'string' ? c.card_id.replace(/^card:/, '') : ''
    if (!live.has(cardId)) return []
    const duration = Number(c.duration_min)
    // Własne klucze: „toString” czy „constructor” dałyby funkcję z Object.prototype jako status.
    const status =
      typeof c.status === 'string' && Object.hasOwn(STATUS_INPUT, c.status)
        ? STATUS_INPUT[c.status]
        : undefined
    const place = typeof c.place === 'string' ? c.place.trim().slice(0, 200) : ''
    const address = typeof c.address === 'string' ? c.address.trim().slice(0, 300) : ''
    const appendText = text(c.append_text, 1000)
    const value = Number(c.amount)
    const currency = typeof c.currency === 'string' ? c.currency.trim().toUpperCase() : 'PLN'
    const amount =
      value > 0 && /^[A-Z]{3}$/.test(currency) && !withAmount.has(cardId)
        ? amountOf(value, Number(c.amount_max), currency)
        : undefined
    const change: CardChange = {
      cardId,
      ...(typeof c.reason === 'string' &&
        c.reason.trim() && { reason: c.reason.trim().slice(0, 300) }),
      ...(isIsoDate(c.date) && inTrip(c.date, trip) && { date: c.date }),
      ...(isIsoTime(c.time) && { time: c.time }),
      ...(duration > 0 && duration <= 1440 && { durationMin: Math.round(duration) }),
      ...(status !== undefined && { status }),
      ...(place && { place }),
      ...(address && { address }),
      ...(appendText && { appendText }),
      ...(amount && { amount }),
      ...(c.to_ideas === true && { toIdeas: true }),
      ...(c.skip === true && { skip: true }),
    }
    const fields = Object.keys(change).filter((k) => k !== 'cardId' && k !== 'reason')
    return fields.length ? [change] : []
  })
}

const MAX_CHECKS = 8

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
): CardChange[] {
  const raw = (input as { cards?: unknown } | null)?.cards
  if (!Array.isArray(raw)) return []
  const live = new Map(cards.filter((c) => !c.deletedAt).map((c) => [c.id, c]))
  return raw.slice(0, MAX_CHECKS).flatMap((item): CardChange[] => {
    const c = (item ?? {}) as Record<string, unknown>
    const cardId = typeof c.card_id === 'string' ? c.card_id.replace(/^card:/, '') : ''
    const card = live.get(cardId)
    if (!card) return []
    const opening = parseOpening(c, now)
    const booking = parseBooking(c, now)
    if (!opening && !booking) return []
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
      },
    ]
  })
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
  if (change.date) {
    patch.date = change.date
    // Nocleg i przejazd przez noc przenosimy w całości: koniec przesuwa się o tyle samo dni,
    // inaczej nocleg 26–28 przeniesiony na 29 kończyłby się przed początkiem.
    const map = cardsOf(doc).get(change.cardId) as Y.Map<unknown> | undefined
    const from = map?.get('date')
    const end = map?.get('endDate')
    if (isIsoDate(from) && isIsoDate(end) && !change.toIdeas)
      patch.endDate = addDays(end, daysBetween(from, change.date))
  }
  if (change.time) patch.time = change.time
  if (change.durationMin) patch.durationMin = change.durationMin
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
  if (change.skip) patch.skipped = true
  if (change.opening) patch.opening = change.opening
  if (change.booking) patch.booking = change.booking
  const appended = [change.appendText, change.amount && amountSyntax(change.amount)]
    .filter(Boolean)
    .join('\n')
  let ok = true
  doc.transact(() => {
    if (Object.keys(patch).length) ok = updateCard(doc, change.cardId, patch) && ok
    if (appended) ok = appendCardText(doc, change.cardId, appended) && ok
  })
  return ok
}

/**
 * Czy karta ma już wszystko ze zmiany (zastosowana albo zmieniona ręcznie). `lines` to pełna treść
 * karty (`cardLines`) — dopisek bywa na końcu długiej treści, poza uciętym `preview`. Zmiana bez
 * żadnego sprawdzalnego pola nie jest „już w karcie”.
 */
export function changeApplied(change: CardChange, card: CardSnapshot, lines: string[]): boolean {
  const text = lines.join('\n')
  return (
    (!change.date || card.date === change.date) &&
    (!change.time || card.time === change.time) &&
    (!change.durationMin || card.durationMin === change.durationMin) &&
    (change.status === undefined || (card.status ?? null) === change.status) &&
    (!change.location || card.location?.name === change.location.name) &&
    (!change.appendText ||
      change.appendText
        .split('\n')
        .filter((l) => l.trim())
        .every((l) => text.includes(l.trim()))) &&
    (!change.amount || Boolean(card.amounts?.length)) &&
    (!change.opening || card.opening?.checkedAt === change.opening.checkedAt) &&
    (!change.booking || card.booking?.checkedAt === change.booking.checkedAt) &&
    (!change.toIdeas || !card.date) &&
    (!change.skip || Boolean(card.skipped))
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
