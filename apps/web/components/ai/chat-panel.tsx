'use client'

import {
  type AiSource,
  addVariant,
  applyCardChange,
  CARD_STATUS_LABELS,
  CARD_TYPE_LABELS,
  type CardChange,
  type CardProposal,
  type CardSnapshot,
  cardLines,
  changeApplied,
  changeStale,
  createCard,
  formatAmount,
  formatShortDate,
  matchingCard,
  openingSummary,
  type ProposalDecision,
  proposalCardInit,
  proposalText,
  readCards,
  type StaleField,
  todayLocal,
  undoable,
  withoutAmounts,
} from '@planer/core'
import { Check, History, Plus, Send, Sparkles, Square, Trash2, X } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useKeyboardInset } from '@/components/card/format-toolbar'
import { TYPE_STYLE } from '@/components/card/type-style'
import { askConfirm } from '@/components/confirm-dialog'
import { cx } from '@/components/ui'
import { chatSuggestions } from '@/lib/chat-suggestions'
import { useExit } from '@/lib/exit'
import { type ChatQuestion, randomId, shareStore } from '@/lib/share-store'
import { offerUndo } from '@/lib/undo'
import { useDismiss } from '@/lib/use-dismiss'
import { useHideWhenInactive } from '@/lib/use-hide-when-inactive'
import { useWide } from '@/lib/use-wide'
import { useCards, useTrip } from '@/lib/yjs/trip-doc'
import { ChangePreviewSheet, Clamp } from './change-preview'
import { LocalClaudeToggle, sourceLabel, useLocalClaude } from './local-claude'
import { AiMarkdown } from './markdown'

type Msg = {
  /** Identyfikator z bazy; świeże wiadomości mają lokalny, aż serwer je zapisze (`saved`). */
  id: string
  saved: boolean
  role: 'user' | 'assistant'
  text: string
  sources: { title: string; url: string }[]
  author?: string | null
  proposals?: CardProposal[]
  changes?: CardChange[]
  decisions?: Record<string, ProposalDecision>
  /** Czym przyszła odpowiedź: API albo lokalny Claude (znaczek pod odpowiedzią). */
  source?: AiSource
  createdAt: string
}
type Budget = { spent: number; limit: number }
type Pending = { author: string; startedAt: number; conversationId?: string }
type ServerMsg = Omit<Msg, 'saved'>
type Setter = (key: string, value: ProposalDecision | null) => void

const DECISION_LABELS: Record<ProposalDecision, string> = {
  idea: 'dodano do pomysłów',
  plan: 'dodano do planu',
  applied: 'zastosowano',
  skipped: 'pominięto',
}
// Odświeżanie rozmowy przy otwartym czacie (pytania drugiej osoby) i przy cudzej odpowiedzi w toku.
const REFRESH_MS = 15_000
const PENDING_MS = 3_000
// Po zerwanym połączeniu: tak świeże pytanie na serwerze to to, które właśnie wysłano.
const RECENT_MS = 15 * 60_000
// Rozmowa na telefonie do czytania bez zasięgu: ostatnie wiadomości wyjazdu.
const OFFLINE_KEY = (tripId: string) => `planer-chat-${tripId}`
const OFFLINE_MAX = 60

/** Rozmowa wyjazdu w pamięci karty przeglądarki: ponowne otwarcie czatu pokazuje ją od razu. */
const memory = new Map<string, Msg[]>()
/**
 * Wybrana rozmowa wyjazdu w tej karcie przeglądarki: id, `new` (pusta, powstanie przy pierwszym
 * pytaniu) albo brak — wtedy serwer daje ostatnio używaną.
 */
const chosen = new Map<string, string>()

function readOffline(tripId: string): Msg[] {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_KEY(tripId)) ?? '[]') as Msg[]
  } catch {
    return []
  }
}
function writeOffline(tripId: string, messages: Msg[]) {
  memory.set(tripId, messages)
  try {
    localStorage.setItem(
      OFFLINE_KEY(tripId),
      JSON.stringify(messages.filter((m) => m.saved).slice(-OFFLINE_MAX)),
    )
  } catch {}
}

const fromServer = (rows: ServerMsg[]): Msg[] => rows.map((m) => ({ ...m, saved: true }))

// Pytanie z innego miejsca aplikacji („ułóż dzień”, „plan B na deszcz”): otwiera czat i od razu je
// wysyła. Odbiera przycisk czatu w widocznym widoku.
let request: { text: string; at: number } | null = null
const requestListeners = new Set<() => void>()
const requestStore = {
  subscribe: (cb: () => void) => {
    requestListeners.add(cb)
    return () => requestListeners.delete(cb)
  },
  get: () => request,
}
export function askChat(text: string) {
  request = { text, at: Date.now() }
  for (const l of requestListeners) l()
}

/** Przycisk czatu w nagłówku wyjazdu. */
export function ChatButton({ onOpenCard }: { onOpenCard: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const wide = useWide()
  // Na telefonie karta z odpowiedzi przykrywa czat; po jej zamknięciu czat wraca.
  const card = useSearchParams().get('card')
  const [reopen, setReopen] = useState(false)
  const sawCard = useRef(false)
  const asked = useSyncExternalStore(requestStore.subscribe, requestStore.get, () => null)
  const [initial, setInitial] = useState<string>()
  useEffect(() => {
    if (!asked) return
    request = null
    setInitial(asked.text)
    setOpen(true)
  }, [asked])
  // Przejście na inny widok zamyka czat; do tego czasu ukryty widok nie zostawia go nad nowym.
  useEffect(() => () => setOpen(false), [])
  const portal = useRef<HTMLDivElement>(null)
  useHideWhenInactive(portal)
  useEffect(() => {
    if (!reopen) return
    if (card) sawCard.current = true
    else if (sawCard.current) {
      sawCard.current = false
      setReopen(false)
      setOpen(true)
    }
  }, [card, reopen])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="czat AI"
        aria-expanded={open}
        className="press island flex size-11 shrink-0 items-center justify-center text-muted hover:text-accent aria-expanded:text-accent"
      >
        <Sparkles className="size-5" aria-hidden="true" />
      </button>
      {/* Portal: Tablica tworzy własny kontekst warstw, więc menu dolne przykrywałoby czat. */}
      {open &&
        createPortal(
          <div ref={portal}>
            <ChatPanel
              wide={wide}
              initial={initial}
              onClose={() => {
                setOpen(false)
                setInitial(undefined)
              }}
              onOpenCard={(id) => {
                // Na szerokim ekranie czat stoi z lewej, a karta z prawej — oba naraz.
                if (!wide) {
                  setOpen(false)
                  sawCard.current = false
                  setReopen(true)
                }
                onOpenCard(id)
              }}
            />
          </div>,
          document.body,
        )}
    </>
  )
}

/** Propozycje kart z czatu: osoba decyduje, czy trafią do pomysłów (bez dnia) albo do planu. */
function Proposals({
  cards,
  decisions,
  decide,
}: {
  cards: CardProposal[]
  decisions: Record<string, ProposalDecision>
  decide: Setter
}) {
  const { doc } = useTrip()
  const existing = useCards()
  const create = (card: CardProposal, target: 'idea' | 'plan') => {
    // Zamiennik (plan B): wariant istniejącej karty — dzień i godzinę bierze z niej.
    const main =
      target === 'plan' && card.variantOf
        ? existing.find((c) => c.id === card.variantOf && !c.deletedAt)
        : undefined
    const id = createCard(doc, proposalCardInit(card, target), new Date(), proposalText(card))
    if (main) addVariant(doc, id, main.id)
  }
  // Dodanie od razu, z „cofnij” jak w reszcie planu; cofnięcie zdejmuje też decyzję.
  const add = (indexes: number[], target: 'idea' | 'plan') => {
    const { undo, dispose } = undoable(doc, () => {
      for (const i of indexes) create(cards[i] as CardProposal, target)
    })
    for (const i of indexes) decide(`p${i}`, target)
    const label =
      indexes.length > 1
        ? `dodano do pomysłów · ${indexes.length}`
        : target === 'plan'
          ? 'karta w planie'
          : 'karta w pomysłach'
    offerUndo(
      label,
      () => {
        undo()
        for (const i of indexes) decide(`p${i}`, null)
      },
      dispose,
    )
  }
  const open = cards.map((_, i) => i).filter((i) => !decisions[`p${i}`])

  return (
    <div className="mt-2 flex flex-col gap-1">
      {cards.map((card, i) => {
        const Icon = TYPE_STYLE[card.type].icon
        const state = decisions[`p${i}`]
        const twin = state ? undefined : matchingCard(card, existing)
        const meta = [
          card.date &&
            (card.endDate && card.endDate !== card.date
              ? `${formatShortDate(card.date)} – ${formatShortDate(card.endDate)}`
              : formatShortDate(card.date)),
          card.time,
          card.location?.name,
          card.amount && formatAmount(card.amount),
        ].filter(Boolean)
        const onMap = card.location?.lat !== undefined
        const replaces = card.variantOf
          ? existing.find((c) => c.id === card.variantOf && !c.deletedAt)
          : undefined
        const planLabel = replaces
          ? 'jako wariant'
          : card.date
            ? `do planu · ${formatShortDate(card.date)}`
            : undefined
        return (
          <section
            key={i}
            className={cx(
              'pop-in rounded-small border border-dashed border-accent p-2',
              state && 'border-solid border-line opacity-60',
            )}
          >
            <p className="flex items-center gap-2 text-sm font-bold">
              <Icon
                className={cx('size-4 shrink-0', TYPE_STYLE[card.type].text)}
                aria-hidden="true"
              />
              <span className="sr-only">{CARD_TYPE_LABELS[card.type]}</span>
              <span className="min-w-0 flex-1 truncate">{card.title}</span>
            </p>
            {meta.length > 0 && <p className="truncate text-xs text-subtle">{meta.join(' · ')}</p>}
            {replaces && (
              <p className="truncate text-xs text-blue">
                zamiast: {replaces.title || 'bez tytułu'}
              </p>
            )}
            {card.address && <p className="truncate text-xs text-subtle">⌖ {card.address}</p>}
            {card.description && <p className="mt-1 text-xs text-text">{card.description}</p>}
            {card.notes && (
              <p className="mt-1 rounded-small bg-raised px-2 py-1 text-xs text-muted">
                <span className="text-subtle">uwagi · </span>
                {card.notes}
              </p>
            )}
            {/* Tylko to, co ma skutki: bilety, rezerwacja i brak pinezki na mapie. */}
            {(card.ticketsUrl || card.booking || !onMap) && (
              <p className="mt-1 flex flex-wrap items-center gap-1">
                {card.ticketsUrl && (
                  <a
                    href={card.ticketsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="press hit rounded-full border border-accent/50 px-2 py-0.5 text-2xs text-accent"
                  >
                    bilety ›
                  </a>
                )}
                {card.booking && (
                  <span className="rounded-full border border-amber/40 px-2 py-0.5 text-2xs text-amber">
                    {card.bookingBy
                      ? `bilety do ${formatShortDate(card.bookingBy)}`
                      : 'do rezerwacji'}
                  </span>
                )}
                {!onMap && (
                  <span className="text-2xs text-subtle">● bez adresu · nie trafi na mapę</span>
                )}
              </p>
            )}
            {twin && (
              <p className="mt-1 truncate text-xs text-amber">
                ● już to masz: {twin.title || 'karta bez tytułu'}
              </p>
            )}
            {state ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-subtle">
                {state !== 'skipped' && <Check className="size-3.5" aria-hidden="true" />}
                {state === 'plan' && card.variantOf
                  ? 'dodano jako wariant'
                  : DECISION_LABELS[state]}
              </p>
            ) : (
              <div className={cx('mt-1 grid gap-1', planLabel ? 'grid-cols-3' : 'grid-cols-2')}>
                {/* Karta z terminem albo zamiennik najpewniej ma trafić do planu — główny wybór. */}
                {planLabel && (
                  <button
                    type="button"
                    onClick={() => add([i], 'plan')}
                    className="min-h-11 rounded-small bg-accent text-xs font-bold text-on-accent"
                  >
                    {planLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => add([i], 'idea')}
                  className={cx(
                    'min-h-11 rounded-small text-xs font-bold',
                    planLabel ? 'border border-accent text-accent' : 'bg-accent text-on-accent',
                  )}
                >
                  do pomysłów
                </button>
                <button
                  type="button"
                  onClick={() => decide(`p${i}`, 'skipped')}
                  className="min-h-11 rounded-small border border-line text-xs text-muted"
                >
                  pomiń
                </button>
              </div>
            )}
          </section>
        )
      })}
      {open.length > 1 && (
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => add(open, 'idea')}
            className="min-h-11 text-xs font-bold text-accent"
          >
            wszystkie do pomysłów · {open.length}
          </button>
          {/* Wszystkie z terminem naraz: inaczej przy kilkunastu kartach to kilkanaście dotknięć. */}
          {open.some((i) => cards[i]?.date || cards[i]?.variantOf) && (
            <button
              type="button"
              onClick={() => add(open, 'plan')}
              className="min-h-11 text-xs font-bold text-accent"
            >
              wszystkie do planu · {open.length}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Wiersze „było → będzie” zmiany. */
function changeRows(change: CardChange, card: CardSnapshot): [string, string, string][] {
  const status = (s: CardSnapshot['status'] | null | undefined) =>
    s ? CARD_STATUS_LABELS[s] : 'bez statusu'
  const rows: [string, string, string][] = []
  if (change.date)
    rows.push([
      'dzień',
      card.date ? formatShortDate(card.date) : 'bez dnia',
      formatShortDate(change.date),
    ])
  if (change.time !== undefined)
    rows.push(['godzina', card.time ?? '—', change.time ?? 'bez godziny'])
  if (change.durationMin !== undefined)
    rows.push([
      'czas',
      card.durationMin ? `${card.durationMin} min` : '—',
      change.durationMin ? `${change.durationMin} min` : 'bez czasu',
    ])
  if (change.endDate)
    rows.push([
      'koniec',
      card.endDate ? formatShortDate(card.endDate) : '—',
      formatShortDate(change.endDate),
    ])
  if (change.endTime) rows.push(['przyjazd', card.endTime ?? '—', change.endTime])
  const destination = change.destination?.name ?? change.destinationName
  if (destination) rows.push(['cel', card.destination?.name ?? '—', destination])
  if (change.type) {
    rows.push(['typ', CARD_TYPE_LABELS[card.type], CARD_TYPE_LABELS[change.type]])
    // Z transportu na inny typ: przyjazd i cel znikają — osoba ma to widzieć przed „zastosuj”.
    if (card.type === 'transport' && change.type !== 'transport') {
      if (card.endTime) rows.push(['przyjazd', card.endTime, 'bez przyjazdu'])
      if (card.destination?.name) rows.push(['cel', card.destination.name, 'bez celu'])
    }
  }
  if (change.pinned !== undefined)
    rows.push(['przypięta', card.pinned ? 'tak' : 'nie', change.pinned ? 'tak' : 'nie'])
  if (change.title) rows.push(['tytuł', withoutAmounts(card.title), change.title])
  for (const line of change.replaceLines ?? [])
    rows.push(['linia', line.old, line.new || 'usunięta'])
  if (change.replaceAmount)
    rows.push([
      'kwota',
      formatAmount(change.replaceAmount.old),
      formatAmount(change.replaceAmount.new),
    ])
  if (change.status !== undefined) rows.push(['status', status(card.status), status(change.status)])
  if (change.location)
    rows.push([
      'miejsce',
      card.location?.name ?? '—',
      [change.location.name, change.location.address].filter(Boolean).join(' · '),
    ])
  if (change.amount) rows.push(['kwota', '—', formatAmount(change.amount)])
  if (change.opening)
    rows.push([
      'godziny',
      card.opening ? openingSummary(card.opening) : '—',
      openingSummary(change.opening),
    ])
  if (change.toIdeas)
    rows.push(['dzień', card.date ? formatShortDate(card.date) : 'bez dnia', 'do pomysłów'])
  if (change.booking)
    rows.push([
      'bilety',
      card.booking ? (card.booking.required ? 'potrzebne' : 'niepotrzebne') : '—',
      [
        change.booking.required ? 'potrzebne' : 'niepotrzebne',
        change.booking.by && `do ${formatShortDate(change.booking.by)}`,
        change.booking.url && new URL(change.booking.url).hostname,
      ]
        .filter(Boolean)
        .join(' · '),
    ])
  if (change.skip) rows.push(['pominięta', '', 'tak'])
  if (change.skip === false) rows.push(['pominięta', 'tak', 'nie — wraca do planu'])
  if (change.appendText) rows.push(['dopisek', '', change.appendText])
  return rows
}

/** Ostrzeżenie przy nieaktualnej zmianie: co było przy propozycji, co jest teraz, co chce AI. */
function StaleNote({ fields }: { fields: StaleField[] }) {
  return (
    <div className="mt-1 text-xs">
      <p className="text-amber">● karta zmieniona po propozycji</p>
      <ul className="mt-0.5 flex flex-col gap-0.5">
        {fields.map((f, row) => (
          // Etykiety się powtarzają (kilka linii).
          <li key={row} className="flex gap-2">
            <span className="w-14 shrink-0 text-subtle">{f.label}</span>
            <span className="min-w-0 flex-1 break-words text-muted">
              było {f.before} · teraz <span className="text-text">{f.now}</span> · AI chce{' '}
              <span className="text-text">{f.wants}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Zmiany istniejących kart od AI: „było → będzie”, a zmienia dopiero „zastosuj” (z „cofnij”). */
function ChangeProposals({
  changes,
  decisions,
  decide,
  onOpenCard,
}: {
  changes: CardChange[]
  decisions: Record<string, ProposalDecision>
  decide: Setter
  onOpenCard: (id: string) => void
}) {
  const { doc } = useTrip()
  const cards = useCards()
  const [failed, setFailed] = useState<number[]>([])
  /** Zmiana otwarta w szybkim podglądzie. */
  const [preview, setPreview] = useState<number | null>(null)
  /**
   * Zastosowanie zmian z potwierdzeniem: po zapisie czytamy karty z dokumentu i decyzję zapisujemy
   * tylko wtedy, gdy zmiana naprawdę w nich jest. Inaczej czat pisał „zastosowano” także wtedy, gdy
   * nic się nie zapisało.
   */
  const apply = (indexes: number[]) => {
    const picked = indexes
      .map((i) => [i, changes[i]] as const)
      .filter((pair): pair is readonly [number, CardChange] => Boolean(pair[1]))
    if (!picked.length) return
    const { undo, dispose } = undoable(doc, () => {
      for (const [, change] of picked) applyCardChange(doc, change, cards)
    })
    const after = readCards(doc)
    const done: number[] = []
    const missed: number[] = []
    for (const [i, change] of picked) {
      const card = after.find((c) => c.id === change.cardId)
      if (card && changeApplied(change, card, cardLines(doc, card.id))) done.push(i)
      else missed.push(i)
    }
    setFailed(missed)
    if (!done.length) {
      undo()
      dispose()
      return
    }
    for (const i of done) decide(`c${i}`, 'applied')
    offerUndo(
      done.length > 1 ? `zastosowano zmian: ${done.length}` : 'zmiana zastosowana',
      () => {
        undo()
        for (const i of done) decide(`c${i}`, null)
      },
      dispose,
    )
  }
  const open = changes
    .map((_, i) => i)
    .filter((i) => {
      const change = changes[i]
      if (!change || decisions[`c${i}`]) return false
      const card = cards.find((c) => c.id === change.cardId && !c.deletedAt)
      if (!card) return false
      const lines = cardLines(doc, change.cardId)
      // Nieaktualna (karta zmieniona po propozycji) tylko pojedynczo — osoba ma zobaczyć, co nadpisze.
      return !changeApplied(change, card, lines) && !changeStale(change, card, lines).length
    })
  const previewed = (() => {
    const change = preview === null ? undefined : changes[preview]
    const card = change && cards.find((c) => c.id === change.cardId && !c.deletedAt)
    if (preview === null || !change || !card) return undefined
    const state =
      decisions[`c${preview}`] ??
      (changeApplied(change, card, cardLines(doc, card.id)) ? ('applied' as const) : undefined)
    const stale = state ? [] : changeStale(change, card, cardLines(doc, card.id))
    return { i: preview, change, card, state, stale }
  })()
  return (
    <div className="mt-2 flex flex-col gap-1">
      {changes.map((change, i) => {
        const card = cards.find((c) => c.id === change.cardId && !c.deletedAt)
        if (!card) return null
        const lines = cardLines(doc, card.id)
        const state =
          decisions[`c${i}`] ??
          (changeApplied(change, card, lines) ? ('applied' as const) : undefined)
        const stale = state ? [] : changeStale(change, card, lines)
        return (
          <section
            key={i}
            className={cx(
              'pop-in rounded-small border border-dashed border-blue p-2',
              state && 'border-solid border-line opacity-60',
            )}
          >
            <p className="flex items-center gap-2 text-sm">
              <span className="text-2xs text-blue">zmiana</span>
              <button
                type="button"
                onClick={() => setPreview(i)}
                className="min-w-0 flex-1 truncate text-left font-bold hover:text-accent"
              >
                {card.title || 'bez tytułu'}
              </button>
            </p>
            {/* Dotknięcie zmiany otwiera podgląd karty; przyciski i „…więcej” działają po swojemu. */}
            <div onClick={() => setPreview(i)} className="cursor-pointer">
              {change.reason && <p className="text-xs text-subtle">{change.reason}</p>}
              <ul className="mt-1 flex flex-col gap-0.5 text-xs">
                {changeRows(change, card).map(([label, before, after], row) => (
                  // Etykiety się powtarzają (kilka linii, „dzień” i „do pomysłów”).
                  <li key={row} className="flex gap-2">
                    <span className="w-14 shrink-0 text-subtle">{label}</span>
                    <Clamp className="flex-1">
                      {before && <span className="text-subtle line-through">{before}</span>}
                      {before && ' → '}
                      <span className="text-text">{after}</span>
                    </Clamp>
                  </li>
                ))}
              </ul>
            </div>
            {stale.length > 0 && <StaleNote fields={stale} />}
            {failed.includes(i) && (
              <p className="mt-1 text-xs text-red">● nie udało się zapisać tej zmiany w karcie</p>
            )}
            {state ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-subtle">
                {state === 'applied' && <Check className="size-3.5" aria-hidden="true" />}
                {DECISION_LABELS[state]}
              </p>
            ) : (
              <div className="mt-1 grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => apply([i])}
                  className="min-h-11 rounded-small bg-blue text-xs font-bold text-bg"
                >
                  zastosuj
                </button>
                <button
                  type="button"
                  onClick={() => decide(`c${i}`, 'skipped')}
                  className="min-h-11 rounded-small border border-line text-xs text-muted"
                >
                  pomiń
                </button>
              </div>
            )}
          </section>
        )
      })}
      {open.length > 1 && (
        <button
          type="button"
          onClick={() => apply(open)}
          className="min-h-11 text-xs font-bold text-blue"
        >
          zastosuj wszystkie · {open.length}
        </button>
      )}
      {previewed && (
        <ChangePreviewSheet
          card={previewed.card}
          change={previewed.change}
          lines={cardLines(doc, previewed.card.id)}
          rows={changeRows(previewed.change, previewed.card)}
          state={previewed.state}
          warning={previewed.stale.length > 0 && <StaleNote fields={previewed.stale} />}
          onApply={() => apply([previewed.i])}
          onSkip={() => decide(`c${previewed.i}`, 'skipped')}
          onOpenCard={() => onOpenCard(previewed.card.id)}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  )
}

/** „dziś”, „wczoraj” albo „14 lip” nad pierwszą wiadomością dnia. */
function dayLabel(iso: string, today: string): string {
  const day = todayLocal(new Date(iso))
  if (day === today) return 'dziś'
  if (day === todayLocal(new Date(Date.now() - 86_400_000))) return 'wczoraj'
  return formatShortDate(day)
}

function ChatPanel({
  wide,
  initial,
  onClose,
  onOpenCard,
}: {
  wide: boolean
  /** Pytanie do wysłania od razu po wczytaniu rozmowy. */
  initial?: string
  onClose: () => void
  onOpenCard: (id: string) => void
}) {
  const { trip } = useTrip()
  const cards = useCards()
  const [messages, setMessagesState] = useState<Msg[]>(
    () => memory.get(trip.id) ?? readOffline(trip.id),
  )
  const [loaded, setLoaded] = useState(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [history, setHistory] = useState(false)
  // Wybór rozmowy czytany w zapytaniach (odświeżanie co kilka sekund widzi zawsze bieżący).
  const choice = useRef<string | undefined>(chosen.get(trip.id))
  const choose = (value: string) => {
    choice.current = value
    chosen.set(trip.id, value)
  }
  const [offline, setOffline] = useState(false)
  // Pytania zadane bez zasięgu: czekają w IndexedDB i lecą same, gdy sieć wróci.
  const [waiting, setWaiting] = useState<ChatQuestion[]>([])
  const [configured, setConfigured] = useState(true)
  const local = useLocalClaude()
  const localOn = Boolean(local.state?.configured && local.state.enabled)
  const [budget, setBudget] = useState<Budget>()
  const [pending, setPending] = useState<Pending | null>(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string>()
  // `viaApi`: lokalny Claude zawiódł — „ponów przez API” zadaje to samo pytanie jednorazowo przez API.
  const [error, setError] = useState<{ text: string; retry?: string; viaApi?: boolean }>()
  const [announce, setAnnounce] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const atBottom = useRef(true)
  const abort = useRef<AbortController | null>(null)
  // Decyzje przy propozycjach w odpowiedzi, która jeszcze się nie zapisała — wysyłamy po „done”.
  const queued = useRef(new Map<string, [string, ProposalDecision | null][]>())
  const keyboard = useKeyboardInset()
  useDismiss(true, onClose)

  const setMessages = (fn: (m: Msg[]) => Msg[]) =>
    setMessagesState((all) => {
      const next = fn(all)
      writeOffline(trip.id, next)
      return next
    })

  const refresh = async () => {
    const asked = choice.current
    const query = asked ? `&conversation=${asked}` : ''
    const r = await fetch(`/api/ai/chat?tripId=${trip.id}${query}`).catch(() => null)
    if (!r?.ok) {
      setOffline(!navigator.onLine)
      if (navigator.onLine && !memory.get(trip.id)?.length)
        setError({ text: 'nie udało się wczytać rozmowy' })
      return null
    }
    const b = (await r.json()) as {
      conversationId: string | null
      messages: ServerMsg[]
      configured: boolean
      budget: Budget
      pending: Pending | null
    }
    // W międzyczasie wybrano inną rozmowę: ta odpowiedź jest już nieaktualna.
    if (choice.current !== asked) return null
    if (b.conversationId) choose(b.conversationId)
    setConversationId(b.conversationId)
    setOffline(false)
    setConfigured(b.configured)
    setBudget(b.budget)
    setPending(b.pending)
    setMessages(() => fromServer(b.messages))
    return b
  }

  const sentInitial = useRef(false)
  useEffect(() => {
    void refresh().finally(() => setLoaded(true))
    return () => abort.current?.abort()
  }, [trip.id])

  // Pytania drugiej osoby i odpowiedź, która dokańcza się w tle (np. po zamknięciu czatu).
  useEffect(() => {
    if (busy || offline) return
    const timer = setInterval(() => void refresh(), pending ? PENDING_MS : REFRESH_MS)
    return () => clearInterval(timer)
  }, [busy, offline, pending, trip.id])

  // Na dół tylko, gdy ktoś już tam jest — czytanie początku długiej odpowiedzi nie skacze.
  useEffect(() => {
    if (atBottom.current) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [messages, status, pending])

  // Pole rośnie z tekstem (do ok. 5 linii).
  useEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`
  }, [input])

  const decide = (message: Msg) => (key: string, value: ProposalDecision | null) => {
    setMessages((all) =>
      all.map((m) => {
        if (m.id !== message.id) return m
        const decisions = { ...m.decisions }
        if (value) decisions[key] = value
        else delete decisions[key]
        return { ...m, decisions }
      }),
    )
    const save = (id: string) =>
      void fetch('/api/ai/chat', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tripId: trip.id, messageId: id, key, value }),
      }).catch(() => {})
    if (message.saved) save(message.id)
    else queued.current.set(message.id, [...(queued.current.get(message.id) ?? []), [key, value]])
  }

  const send = async (text: string, viaApi = false) => {
    const question = text.trim()
    if (!question || busy) return
    // Bez zasięgu pytanie nie przepada: wraca do kolejki i poleci po powrocie sieci.
    if (!navigator.onLine) {
      const job: ChatQuestion = {
        id: randomId(),
        tripId: trip.id,
        text: question,
        createdAt: Date.now(),
      }
      setInput('')
      setWaiting((all) => [...all, job])
      await shareStore.put('questions', job).catch(() => {})
      return
    }
    setInput('')
    setError(undefined)
    setBusy(true)
    atBottom.current = true
    const now = new Date().toISOString()
    const askId = `u-${Date.now()}`
    const answerId = `a-${Date.now()}`
    setMessages((m) => [
      ...m,
      { id: askId, saved: false, role: 'user', text: question, sources: [], createdAt: now },
      { id: answerId, saved: false, role: 'assistant', text: '', sources: [], createdAt: now },
    ])
    const patch = (fn: (m: Msg) => Msg) =>
      setMessages((all) => all.map((m) => (m.id === answerId ? fn(m) : m)))
    const drop = () => setMessages((all) => all.filter((m) => m.id !== askId && m.id !== answerId))
    abort.current = new AbortController()
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tripId: trip.id,
          message: question,
          conversationId: choice.current === 'new' ? null : (choice.current ?? null),
          ...(viaApi && { viaApi: true }),
        }),
        signal: abort.current.signal,
      })
      if (!res.ok || !res.body) {
        const b = await res.json().catch(() => ({}))
        // Pytanie nie poszło: wraca do pola, żeby nie trzeba było pisać od nowa.
        drop()
        setInput(question)
        setError({
          text: b.error ?? 'AI nie odpowiedziało',
          ...(b.viaApi && { retry: question, viaApi: true }),
        })
        if (res.status === 409) void refresh()
        if (b.local) void local.refresh()
        return
      }
      // Odpowiedź w formacie SSE: event: text|status|proposal|changes|done|error.
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ''
      let finished = false
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += value
        const events = buffer.split('\n\n')
        buffer = events.pop() ?? ''
        for (const raw of events) {
          const event = raw.match(/^event: (.+)$/m)?.[1]
          const data = JSON.parse(raw.match(/^data: (.+)$/m)?.[1] ?? '{}')
          if (event === 'conversation') {
            choose(data.id)
            setConversationId(data.id)
          } else if (event === 'text') {
            setStatus(undefined)
            patch((m) => ({ ...m, text: m.text + data.delta }))
          } else if (event === 'status') setStatus(data.text)
          else if (event === 'proposal')
            patch((m) => ({ ...m, proposals: [...(m.proposals ?? []), ...data.cards] }))
          else if (event === 'changes')
            patch((m) => ({ ...m, changes: [...(m.changes ?? []), ...data.changes] }))
          else if (event === 'done') {
            finished = true
            const waiting = queued.current.get(answerId) ?? []
            queued.current.delete(answerId)
            setMessages((all) =>
              all.map((m) =>
                m.id === answerId
                  ? {
                      ...m,
                      id: data.id ?? m.id,
                      saved: Boolean(data.id),
                      sources: data.sources,
                      source: data.source,
                    }
                  : m.id === askId
                    ? { ...m, id: data.questionId ?? m.id, saved: Boolean(data.questionId) }
                    : m,
              ),
            )
            for (const [key, v] of waiting)
              if (data.id)
                void fetch('/api/ai/chat', {
                  method: 'PATCH',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ tripId: trip.id, messageId: data.id, key, value: v }),
                }).catch(() => {})
            setBudget(data.budget)
            // Lokalny Claude odpadł w trakcie: tekst został zapisany, a pod nim błąd z przyciskiem.
            if (data.failure)
              setError({ text: data.failure.message, retry: question, viaApi: true })
            setAnnounce(data.stopped ? 'odpowiedź przerwana' : 'odpowiedź gotowa')
          } else if (event === 'error') {
            finished = true
            drop()
            setError({
              text: data.message,
              retry: data.retry ? question : undefined,
              viaApi: Boolean(data.viaApi),
            })
          }
        }
      }
      // Strumień zamknięty bez „done” (np. przez serwer pośredni): stan bierzemy z serwera.
      if (!finished) void refresh()
    } catch (e) {
      // Zamknięcie czatu przerywa tylko czytanie — serwer dokończy i zapisze odpowiedź.
      if ((e as Error).name !== 'AbortError') {
        // Serwer nie zależy od połączenia: pytanie mogło dojść, a odpowiedź trwa albo już jest.
        // „Ponów” tylko wtedy, gdy pytania na serwerze nie ma, inaczej poszłoby drugi raz.
        const state = await refresh()
        const last = state?.messages.findLast((m) => m.role === 'user')
        const arrived =
          Boolean(state?.pending) ||
          (last?.text === question && Date.now() - Date.parse(last.createdAt) < RECENT_MS)
        if (!arrived) {
          drop()
          setError({
            text: navigator.onLine ? 'połączenie przerwane' : 'brak zasięgu',
            retry: question,
          })
        }
      }
    } finally {
      setBusy(false)
      setStatus(undefined)
    }
  }

  // Kolejka pytań bez zasięgu: wczytanie przy wejściu, wysyłka po powrocie sieci (po jednym).
  useEffect(() => {
    let alive = true
    const load = async () => {
      const all = await shareStore.all('questions').catch(() => [])
      if (alive)
        setWaiting(
          all.filter((q) => q.tripId === trip.id).sort((a, b) => a.createdAt - b.createdAt),
        )
    }
    void load()
    const flush = async () => {
      if (!navigator.onLine) return
      const all = (await shareStore.all('questions').catch(() => []))
        .filter((q) => q.tripId === trip.id)
        .sort((a, b) => a.createdAt - b.createdAt)
      for (const job of all) {
        await shareStore.delete('questions', job.id).catch(() => {})
        setWaiting((rest) => rest.filter((q) => q.id !== job.id))
        await send(job.text)
      }
    }
    window.addEventListener('online', flush)
    return () => {
      alive = false
      window.removeEventListener('online', flush)
    }
  }, [trip.id])

  // Pytanie z przycisku „ułóż dzień” / „plan B”: wysyłamy raz, po wczytaniu rozmowy.
  useEffect(() => {
    if (!loaded || !initial || sentInitial.current || offline) return
    sentInitial.current = true
    void send(initial)
  }, [loaded, initial, offline])

  const stop = () =>
    void fetch('/api/ai/chat/stop', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tripId: trip.id }),
    }).catch(() => {})

  // „Nowa rozmowa”: nic nie ginie, poprzednia zostaje w historii. Rozmowa powstaje przy pierwszym pytaniu.
  const startNew = () => {
    choose('new')
    setConversationId(null)
    setHistory(false)
    setError(undefined)
    setMessages(() => [])
  }

  const openConversation = (id: string) => {
    choose(id)
    setHistory(false)
    setError(undefined)
    setMessages(() => [])
    void refresh()
  }

  // Na telefonie Enter to nowa linia (wysyła przycisk), na komputerze wysyła.
  const coarse = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
    [],
  )
  const exit = useExit(wide ? 'panel-left' : 'sheet')
  const overBudget = Boolean(budget && budget.spent >= budget.limit)
  // Limit kończy się po cichu: od 80% mówimy o tym zawczasu, zamiast nagle zamilknąć.
  const budgetLow = Boolean(budget && !overBudget && budget.spent >= budget.limit * 0.8)
  // Offline nie blokuje pola: pytanie wchodzi do kolejki.
  // Lokalny Claude nie potrzebuje klucza API i nie liczy się do limitu.
  const blocked = !localOn && (!configured || overBudget)
  const today = todayLocal()
  const suggestions = useMemo(() => chatSuggestions(trip, cards, today), [trip, cards, today])
  const exists = (id: string) => cards.some((c) => c.id === id && !c.deletedAt)
  // Cudza odpowiedź w innej rozmowie nie blokuje czytania tej; pytanie i tak poczeka (409).
  const otherAsking =
    pending && !busy && (!pending.conversationId || pending.conversationId === conversationId)
      ? pending
      : null

  const panel = (
    <section
      className={cx(
        'island flex flex-col overflow-hidden',
        wide ? 'panel-left-in h-full rounded-none border-y-0 border-l-0' : 'sheet-in mx-px mb-px',
      )}
      style={
        wide
          ? undefined
          : {
              height: `calc(85dvh - ${keyboard}px)`,
              marginBottom: keyboard || undefined,
              paddingBottom: keyboard ? 0 : 'env(safe-area-inset-bottom)',
            }
      }
    >
      <header className="flex items-center gap-1 border-b border-line p-1">
        <Sparkles className="ml-2 size-4 text-accent" aria-hidden="true" />
        <h2 className="flex-1 truncate px-1 text-sm font-bold">czat · {trip.title}</h2>
        <button
          type="button"
          onClick={() => setHistory((v) => !v)}
          aria-pressed={history}
          aria-label="historia rozmów"
          title="historia rozmów"
          className={cx(
            'press flex size-11 items-center justify-center hover:text-accent',
            history ? 'text-accent' : 'text-muted',
          )}
        >
          <History className="size-5" aria-hidden="true" />
        </button>
        {(messages.length > 0 || history) && (
          <button
            type="button"
            onClick={startNew}
            disabled={busy}
            aria-label="nowa rozmowa"
            title="nowa rozmowa"
            className="press flex size-11 items-center justify-center text-muted hover:text-accent disabled:opacity-50"
          >
            <Plus className="size-5" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="zamknij czat"
          className="press flex size-11 items-center justify-center text-muted hover:text-accent"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>

      {history ? (
        <ConversationHistory
          tripId={trip.id}
          current={conversationId}
          running={pending?.conversationId}
          onOpen={openConversation}
          onNew={startNew}
          onDeleted={(id) => {
            if (id === conversationId) startNew()
          }}
        />
      ) : (
        <>
          <div
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget
              atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
            }}
            className="flex flex-1 flex-col gap-3 overflow-y-auto p-3 text-sm leading-relaxed"
          >
            {offline && (
              <p className="text-xs text-subtle">
                ● offline · rozmowa do czytania; pytanie wyślę, gdy wróci zasięg
              </p>
            )}
            {loaded && messages.length === 0 && !offline && (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-subtle">
                  AI czyta cały plan wyjazdu i pliki, szuka w sieci i proponuje karty — do pomysłów
                  albo planu trafiają dopiero po Twoim wyborze.
                </p>
                <div className="flex flex-wrap gap-1">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void send(s)}
                      disabled={blocked || busy}
                      className="min-h-11 rounded-small border border-line px-3 text-left text-xs text-muted hover:text-accent disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => {
              const prev = messages[i - 1]
              const day = dayLabel(m.createdAt, today)
              const newDay = !prev || dayLabel(prev.createdAt, today) !== day
              return (
                <Fragment key={m.id}>
                  {newDay && (
                    <p className="flex items-center gap-2 text-2xs text-subtle" aria-hidden="true">
                      <span className="h-px flex-1 bg-line" />
                      {day}
                      <span className="h-px flex-1 bg-line" />
                    </p>
                  )}
                  {m.role === 'user' ? (
                    <div className="ml-8 self-end rounded-island bg-active px-3 py-2">
                      {m.author && <p className="text-2xs text-subtle">{m.author}</p>}
                      <p className="whitespace-pre-wrap">{m.text}</p>
                    </div>
                  ) : (
                    <div className="mr-4">
                      {m.text ? (
                        <AiMarkdown text={m.text} onCard={onOpenCard} exists={exists} />
                      ) : (
                        <p className="text-subtle">{status ?? 'myślę…'}</p>
                      )}
                      {m.proposals && m.proposals.length > 0 && (
                        <Proposals
                          cards={m.proposals}
                          decisions={m.decisions ?? {}}
                          decide={decide(m)}
                        />
                      )}
                      {m.changes && m.changes.length > 0 && (
                        <ChangeProposals
                          changes={m.changes}
                          decisions={m.decisions ?? {}}
                          decide={decide(m)}
                          onOpenCard={onOpenCard}
                        />
                      )}
                      {m.sources.length > 0 && (
                        <ul className="mt-2 flex flex-col gap-0.5 text-2xs">
                          {m.sources.map((s) => (
                            <li key={s.url} className="truncate">
                              <a
                                href={s.url}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="text-accent"
                              >
                                ↗ {s.title || s.url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                      {m.saved && (m.source === 'local' || local.state?.configured) && (
                        <p className="mt-1 text-2xs text-subtle">
                          {sourceLabel(m.source ?? 'api')}
                        </p>
                      )}
                    </div>
                  )}
                </Fragment>
              )
            })}
            {/* Stan pracy w trakcie pisania odpowiedzi (np. „czytam bilet.pdf…”) — w tym samym miejscu. */}
            {budgetLow && budget && (
              <p className="text-xs text-amber">
                ● limit AI prawie wyczerpany: zostało{' '}
                {formatAmount({
                  value: Math.round((budget.limit - budget.spent) * 100) / 100,
                  currency: 'PLN',
                })}{' '}
                do końca miesiąca
              </p>
            )}
            {waiting.map((q) => (
              <div
                key={q.id}
                className="ml-8 self-end rounded-island border border-dashed border-line px-3 py-2"
              >
                <p className="whitespace-pre-wrap text-muted">{q.text}</p>
                <p className="text-2xs text-subtle">● czeka na zasięg</p>
              </div>
            ))}
            {busy && status && messages.at(-1)?.text && (
              <p className="text-xs text-subtle">{status}</p>
            )}
            {otherAsking && (
              <p className="text-xs text-subtle">{otherAsking.author} pyta · odpowiedź w drodze…</p>
            )}
            {error && (
              <p className="flex items-center gap-2 text-xs text-red">
                <span className="flex-1">● {error.text}</span>
                {error.retry && (
                  <button
                    type="button"
                    onClick={() => void send(error.retry as string)}
                    disabled={busy}
                    className="press min-h-11 px-2 font-bold text-accent"
                  >
                    ponów
                  </button>
                )}
                {error.retry && error.viaApi && (
                  <button
                    type="button"
                    onClick={() => void send(error.retry as string, true)}
                    disabled={busy}
                    className="press min-h-11 px-2 font-bold text-accent"
                  >
                    ponów przez API
                  </button>
                )}
              </p>
            )}
            {!configured && !localOn && (
              <p className="text-xs text-muted">
                ● AI nie jest skonfigurowane na serwerze (klucz API)
              </p>
            )}
            <p className="sr-only" aria-live="polite">
              {announce}
            </p>
          </div>

          {local.state?.configured && (
            <div className="border-t border-line px-3">
              <LocalClaudeToggle
                state={local.state}
                onChange={(on) => void local.setEnabled(on)}
                compact
              />
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (busy) stop()
              else void send(input)
            }}
            className="flex items-end gap-1 border-t border-line p-1"
          >
            <textarea
              ref={field}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || coarse) return
                e.preventDefault()
                void send(input)
              }}
              rows={1}
              maxLength={4000}
              aria-label="pytanie do AI"
              placeholder={
                overBudget && !localOn
                  ? 'limit AI na ten miesiąc wyczerpany'
                  : offline
                    ? 'bez zasięgu — wyślę, gdy wróci'
                    : 'zapytaj o plan…'
              }
              disabled={blocked}
              className="max-h-32 min-h-11 flex-1 resize-none rounded-small border border-line bg-raised px-3 py-2.5 text-text placeholder:text-subtle focus:border-accent focus:outline-none"
            />
            {busy ? (
              <button
                type="submit"
                aria-label="zatrzymaj odpowiedź"
                title="zatrzymaj"
                className="press flex size-11 shrink-0 items-center justify-center rounded-small border border-line text-text hover:text-red"
              >
                <Square className="size-4 fill-current" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || blocked || Boolean(otherAsking)}
                aria-label="wyślij"
                className="press flex size-11 shrink-0 items-center justify-center rounded-small bg-accent text-on-accent disabled:opacity-50"
              >
                <Send className="size-4" aria-hidden="true" />
              </button>
            )}
          </form>
        </>
      )}
      {/* Koszt widać dopiero, gdy zaczyna mieć znaczenie; całość jest w ustawieniach. */}
      {budget && budget.spent >= budget.limit / 2 && (
        <p className="px-3 pb-2 text-2xs text-subtle">
          AI w tym miesiącu:{' '}
          {formatAmount({ value: Math.round(budget.spent * 100) / 100, currency: 'PLN' })} z{' '}
          {formatAmount({ value: budget.limit, currency: 'PLN' })}
        </p>
      )}
    </section>
  )

  // Na szerokim ekranie panel z lewej obok planu (karta otwiera się z prawej), bez przyciemnienia.
  if (wide)
    return (
      <div
        ref={exit}
        role="dialog"
        aria-label="czat AI"
        className="fixed inset-y-0 left-0 z-(--z-panel) flex w-[420px] flex-col"
      >
        {panel}
      </div>
    )
  return (
    <div
      ref={exit}
      role="dialog"
      aria-modal="true"
      aria-label="czat AI"
      className="fade-in fixed inset-0 z-(--z-panel) flex flex-col bg-bg/70"
    >
      <button
        type="button"
        aria-label="zamknij czat"
        onClick={onClose}
        className="min-h-12 flex-1"
      />
      {panel}
    </div>
  )
}

type Conversation = {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  author: string | null
  messages: number
  open: number
}

/** Historia rozmów wyjazdu (wspólna dla obu osób): wybór otwiera rozmowę i można ją ciągnąć dalej. */
function ConversationHistory({
  tripId,
  current,
  running,
  onOpen,
  onNew,
  onDeleted,
}: {
  tripId: string
  current: string | null
  running?: string
  onOpen: (id: string) => void
  onNew: () => void
  onDeleted: (id: string) => void
}) {
  const [items, setItems] = useState<Conversation[]>()
  const [error, setError] = useState<string>()

  const load = async () => {
    const r = await fetch(`/api/ai/conversations?tripId=${tripId}`).catch(() => null)
    if (!r?.ok) {
      setError(navigator.onLine ? 'nie udało się wczytać historii' : 'historia wymaga zasięgu')
      return
    }
    setError(undefined)
    setItems(((await r.json()) as { conversations: Conversation[] }).conversations)
  }

  useEffect(() => {
    void load()
  }, [tripId])

  const remove = async (c: Conversation) => {
    const ok = await askConfirm({
      title: 'usunąć rozmowę?',
      body: `„${c.title}” zniknie z historii razem z odpowiedziami. Karty dodane z niej zostają.`,
      confirm: 'usuń rozmowę',
      danger: true,
    })
    if (!ok) return
    const r = await fetch(`/api/ai/conversations?tripId=${tripId}&id=${c.id}`, {
      method: 'DELETE',
    }).catch(() => null)
    if (!r?.ok) {
      const b = await r?.json().catch(() => ({}))
      setError(b?.error ?? 'nie udało się usunąć rozmowy')
      return
    }
    setItems((all) => all?.filter((x) => x.id !== c.id))
    onDeleted(c.id)
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto p-1 text-sm">
      <button
        type="button"
        onClick={onNew}
        className="press flex min-h-11 items-center gap-2 rounded-inner px-3 font-bold text-accent hover:bg-raised"
      >
        <Plus className="size-4" aria-hidden="true" /> nowa rozmowa
      </button>
      {error && <p className="px-3 py-2 text-xs text-red">● {error}</p>}
      {!items && !error && <p className="px-3 py-2 text-xs text-subtle">wczytuję…</p>}
      {items?.length === 0 && (
        <p className="px-3 py-2 text-xs text-subtle">jeszcze nie było żadnej rozmowy</p>
      )}
      <ul className="flex flex-col">
        {items?.map((c) => (
          <li key={c.id} className="flex items-center">
            <button
              type="button"
              onClick={() => onOpen(c.id)}
              aria-current={c.id === current || undefined}
              className={cx(
                'press flex min-h-14 min-w-0 flex-1 flex-col justify-center rounded-inner px-3 py-1.5 text-left hover:bg-raised',
                c.id === current && 'bg-active',
              )}
            >
              <span className={cx('truncate', c.id === current && 'text-accent')}>{c.title}</span>
              <span className="truncate text-xs text-subtle">
                {[
                  formatShortDate(c.updatedAt.slice(0, 10)),
                  c.author,
                  `${c.messages} wiad.`,
                  c.id === running && 'odpowiedź w drodze…',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {c.open > 0 && <span className="text-amber"> · ● {c.open} do decyzji</span>}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void remove(c)}
              disabled={c.id === running}
              aria-label={`usuń rozmowę „${c.title}”`}
              title="usuń rozmowę"
              className="press flex size-11 shrink-0 items-center justify-center text-subtle hover:text-red disabled:opacity-40"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
