import type * as Y from 'yjs'
import { formatAmount } from './amounts'
import { readAttachments } from './attachments'
import { type Booking, bookingStale } from './booking'
import {
  arrivalLabel,
  CARD_STATUS_LABELS,
  CARD_TYPE_LABELS,
  type CardSnapshot,
  variantsByMain,
} from './cards'
import { formatDateSpan, formatDayHeader, formatDayMonth } from './dates'
import { openingProblem, openingStale, openingSummary } from './opening'
import {
  cardsOf,
  contentOf,
  dayIndexOf,
  fragmentLines,
  groupCardsByDay,
  readCards,
} from './trip-doc'

// Wyjazd jako tekst dla czatu AI: dni, karty z polami i treścią, załączniki z identyfikatorami
// (model może je odczytać narzędziem). Karty z kosza pomijamy.

export type TripMetaForAi = {
  title: string
  startDate?: string | null
  endDate?: string | null
  currencies: string[]
  timezone?: string
  /** Podróżni wyjazdu — kwoty „na osobę” liczą się razy tyle. */
  travelers?: number
}

/** Około 15 tys. tokenów — dalej treść kart jest skracana (najpierw do 3 linii, potem do tytułu). */
const MAX_CHARS = 60_000

function cardBlock(
  card: CardSnapshot,
  lines: string[],
  files: { id: string; name: string; mime: string }[],
  maxLines: number,
  twin?: string,
): string {
  const problem = openingProblem(card)
  const meta = [
    card.time && `godz. ${card.time}`,
    arrivalLabel(card) && `przyjazd ${card.endTime}${card.endDate ? ` (${card.endDate})` : ''}`,
    card.durationMin && `${card.durationMin} min`,
    card.endDate && !card.endTime && `do ${card.endDate}`,
    card.status && CARD_STATUS_LABELS[card.status],
    // Pominięta zostaje w dniu, ale nie zajmuje czasu i nie liczy się do sum — model musi to wiedzieć.
    card.skipped && 'pominięta (nie liczy się do sum ani planu)',
    card.location?.name &&
      `miejsce: ${card.location.name}${card.location.address ? ` (${card.location.address})` : ''}${
        card.location.lat !== undefined
          ? ` [${card.location.lat.toFixed(5)},${card.location.lng?.toFixed(5)}]`
          : ''
      }`,
    card.destination?.name && `dokąd: ${card.destination.name}`,
    // Każda kwota osobno (nie suma): model wskazuje potem konkretną kwotę do podmiany.
    card.amounts?.length && `kwoty: ${card.amounts.map(formatAmount).join(', ')}`,
    card.linkPreview?.url && `link: ${card.linkPreview.url}`,
    card.pinned && 'przypięta',
    card.opening &&
      `otwarte: ${openingSummary(card.opening)}${openingStale(card.opening) ? ' (sprawdzone dawno — warto sprawdzić ponownie)' : ''}`,
    card.opening?.note,
    card.booking && bookingLine(card.booking),
    // Kolizję z godzinami liczy aplikacja — model ma ją widzieć, a nie wyliczać od nowa.
    problem && `uwaga: ${problem.label}`,
    twin && `duplikat: card:${twin}`,
  ].filter(Boolean)
  const body = lines.slice(1, 1 + maxLines)
  const out = [
    `- [${CARD_TYPE_LABELS[card.type]}] **${card.title || 'bez tytułu'}** (card:${card.id})`,
  ]
  if (meta.length) out.push(`  ${meta.join(' · ')}`)
  for (const line of body) out.push(`  > ${line}`)
  if (lines.length - 1 > maxLines) out.push(`  > … (${lines.length - 1 - maxLines} linii więcej)`)
  for (const f of files)
    out.push(`  plik: ${f.name} (att:${f.id}, ${f.mime === 'application/pdf' ? 'PDF' : 'zdjęcie'})`)
  return out.join('\n')
}

/** „bilety: potrzebne do 5 maja · kasa: coopculture.it” albo „bilety: niepotrzebne”. */
function bookingLine(booking: Booking): string {
  let host = ''
  try {
    host = booking.url ? new URL(booking.url).hostname.replace(/^www\./, '') : ''
  } catch {}
  return [
    `bilety: ${booking.required ? 'potrzebne' : 'niepotrzebne'}${booking.required && booking.by ? ` do ${formatDayMonth(booking.by)}` : ''}${bookingStale(booking) ? ' (sprawdzone dawno — warto sprawdzić ponownie)' : ''}`,
    host && `kasa: ${host}`,
    booking.note,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function tripContext(
  doc: Y.Doc,
  trip: TripMetaForAi,
  rates: Record<string, number> = {},
): string {
  const cards = readCards(doc).filter((c) => !c.deletedAt)
  const map = cardsOf(doc)
  const linesOf = new Map(
    cards.map((c) => [c.id, fragmentLines(contentOf(map.get(c.id) as Y.Map<unknown>))]),
  )
  const filesOf = new Map<string, { id: string; name: string; mime: string }[]>()
  for (const a of readAttachments(doc)) filesOf.set(a.cardId, [...(filesOf.get(a.cardId) ?? []), a])
  const groups = groupCardsByDay(cards, trip)
  const variants = variantsByMain(cards)

  // Te same miejsca albo tytuły w dwóch kartach: model ma o tym wiedzieć, zamiast opisywać obie.
  const twins = new Map<string, string>()
  const seen = new Map<string, string>()
  for (const c of cards) {
    for (const key of [c.title, c.location?.name].filter(Boolean)) {
      const plain = (key as string).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
      if (!plain) continue
      const first = seen.get(plain)
      if (first && first !== c.id) {
        twins.set(c.id, first)
        twins.set(first, c.id)
      } else seen.set(plain, c.id)
    }
  }

  const render = (maxLines: number) => {
    const one = (c: CardSnapshot) =>
      cardBlock(c, linesOf.get(c.id) ?? [], filesOf.get(c.id) ?? [], maxLines, twins.get(c.id))
    const block = (c: CardSnapshot) => {
      const options = variants.get(c.id)
      if (!options) return one(c)
      const note = c.variantChosen ? 'wybrane; inne opcje:' : 'jeszcze do wyboru; inne opcje:'
      return [one(c), `(${note})`, ...options.map(one)].join('\n')
    }
    const parts = [
      `# Wyjazd: ${trip.title} (${formatDateSpan(trip.startDate, trip.endDate)})`,
      [
        `waluty: PLN${trip.currencies.length ? `, ${trip.currencies.join(', ')} (główna: ${trip.currencies[0]})` : ''}`,
        trip.timezone && `strefa czasowa: ${trip.timezone}`,
        trip.travelers && `podróżni: ${trip.travelers}`,
        Object.keys(rates).length &&
          `kursy NBP (ostatnie): ${Object.entries(rates)
            .map(([c, r]) => `1 ${c} = ${r.toFixed(4)} zł`)
            .join(', ')}`,
      ]
        .filter(Boolean)
        .join(' · '),
    ]
    if (groups.pinned.length) parts.push('## Przypięte', ...groups.pinned.map(block))
    for (const day of groups.days) {
      const index = dayIndexOf(day.date, trip.startDate, trip.endDate)
      parts.push(
        `## ${formatDayHeader(day.date)} (${day.date})${index ? ` · dzień ${index}` : ' · poza datami wyjazdu'}`,
        ...(day.cards.length ? day.cards.map(block) : ['(nic nie zaplanowano)']),
      )
    }
    if (groups.drafts.length)
      parts.push(
        '## Szkice z importu (bez dnia — czekają na zatwierdzenie)',
        ...groups.drafts.map(block),
      )
    if (groups.ideas.length)
      parts.push('## Pomysły (bez dnia — do ułożenia w plan)', ...groups.ideas.map(block))
    return parts.join('\n\n')
  }

  for (const maxLines of [Number.POSITIVE_INFINITY, 3, 0]) {
    const text = render(maxLines)
    if (text.length <= MAX_CHARS || maxLines === 0) return text
  }
  return render(0)
}
