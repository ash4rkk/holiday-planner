import { nanoid } from 'nanoid'
import * as Y from 'yjs'
import { parseAmounts, withoutAmounts } from './amounts'
import {
  byDayPlace,
  CARD_SIZE,
  CARD_STATUSES,
  CARD_TYPES,
  type CardFields,
  type CardSnapshot,
  type CardStatus,
  type CardType,
  type EditableCardFields,
  GRID,
  TRASH_DAYS,
} from './cards'
import { addDays, dateRange, daysBetween, isIsoDate, isIsoTime } from './dates'
import { yMapEntries, yMapValues } from './ymap'

// Dokument Yjs wyjazdu (docs/plan.md, „Dokument Yjs wyjazdu”):
//   cards:  Y.Map<cardId, Y.Map>  — pola CardFields + `content: Y.XmlFragment`
//   edges, widgets — Tablica (board.ts); `frames` z dawnych ramek-grup już nieczytane

export type CardMap = Y.Map<unknown>

const DAY_STACK_GAP = GRID * 3

/** Miejsce pod kartami danego dnia na Tablicy — inaczej obrys dnia rozjechałby się po całej planszy. */
function daySlot(doc: Y.Doc, date: string, except?: string): { x: number; y: number } | undefined {
  let slot: { x: number; y: number } | undefined
  for (const [id, card] of yMapEntries(cardsOf(doc))) {
    // Noclegi są belką nad dniami, nie miejscem w kolumnie.
    if (id === except || card.get('date') !== date || card.get('deletedAt')) continue
    if (card.get('type') === 'stay') continue
    const x = coord(card.get('x'))
    const top = coord(card.get('y'))
    // Pozycja spoza liczb (dokument od klienta) nie może wyznaczyć miejsca nowej karty.
    if (x === undefined || top === undefined) continue
    const y = top + (coord(card.get('h')) ?? CARD_SIZE.h) + DAY_STACK_GAP
    if (!slot || y > slot.y) slot = { x, y }
  }
  return slot
}

/**
 * Przywraca kolejność w kolumnie dnia (przypięte na górze, dalej wg godzin). Zmienia tylko `y` i tylko wtedy, gdy kolejność się
 * rozjechała. Dzień ułożony ręcznie (karty w różnych miejscach) zostaje bez zmian.
 */
function tidyDay(doc: Y.Doc, date: string) {
  const day = yMapValues(cardsOf(doc))
    .filter((c) => c.get('date') === date && !c.get('deletedAt') && c.get('type') !== 'stay')
    .map((card) => ({
      card,
      time: str(card.get('time')),
      createdAt: str(card.get('createdAt')) ?? '',
      pinned: card.get('pinned') as boolean | undefined,
      x: coord(card.get('x')),
      y: coord(card.get('y')),
      h: coord(card.get('h')) ?? CARD_SIZE.h,
    }))
    .sort(byDayPlace)
  // Karta z pozycją spoza liczb: bez układania, inaczej NaN trafiłby do `y` całego dnia.
  if (day.some((c) => c.x === undefined || c.y === undefined)) return
  const xs = day.map((c) => c.x as number)
  if (Math.max(...xs) - Math.min(...xs) >= CARD_SIZE.w / 2) return
  if (
    day.every((c, i) => !i || (c.y as number) > ((day[i - 1] as (typeof day)[number]).y as number))
  )
    return

  let y = Math.min(...day.map((c) => c.y as number))
  for (const c of day) {
    c.card.set('y', y)
    y += c.h + DAY_STACK_GAP
  }
}

/** Współrzędna z dokumentu: skończona liczba albo undefined. */
const coord = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

export function cardsOf(doc: Y.Doc): Y.Map<CardMap> {
  return doc.getMap<CardMap>('cards')
}

/** Karta po id, tylko gdy to Y.Map (id z `variantOf` pochodzi wprost z dokumentu). */
export function cardMap(doc: Y.Doc, id: string): CardMap | undefined {
  const card = cardsOf(doc).get(id)
  return card instanceof Y.Map ? card : undefined
}

/** Dokument wyjazdu z zapisanego stanu (`trip_docs.state`) — serwer, sync, worker. */
export function docFromState(state: Uint8Array): Y.Doc {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, state)
  return doc
}

export function contentOf(card: CardMap): Y.XmlFragment {
  return card.get('content') as Y.XmlFragment
}

/** Wszystkie linie treści karty (bez skrótu `preview`, uciętego do 160 znaków). */
export function cardLines(doc: Y.Doc, id: string): string[] {
  const card = cardMap(doc, id)
  const content = card && contentOf(card)
  return content instanceof Y.XmlFragment ? fragmentLines(content) : []
}

/** Nowa karta; zwraca jej id. Pozycję na tablicy dostaje w siatce, żeby etap 2 miał co pokazać. */
export function createCard(
  doc: Y.Doc,
  init: { type: CardType } & Partial<EditableCardFields> & { x?: number; y?: number },
  now = new Date(),
  text?: string,
  /** Stałe id zamiast losowego: ta sama karta z dwóch urządzeń to jeden klucz mapy, nie duplikat. */
  fixedId?: string,
): string {
  const cards = cardsOf(doc)
  const id = fixedId ?? nanoid(12)
  const n = cards.size
  const fields: CardFields = {
    x: (n % 4) * (CARD_SIZE.w + 40),
    y: Math.floor(n / 4) * (CARD_SIZE.h + 40),
    ...(init.date && daySlot(doc, init.date)),
    ...CARD_SIZE,
    attachmentIds: [],
    pinned: false,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...init,
  }
  doc.transact(() => {
    const card = new Y.Map<unknown>()
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) card.set(key, value)
    }
    card.set('content', new Y.XmlFragment())
    cards.set(id, card)
    // Treść dopiero po dołączeniu do dokumentu (odczyt typu przed tym Yjs zgłasza jako błąd).
    const content = card.get('content') as Y.XmlFragment
    for (const line of (text ?? '').split('\n').filter((l) => l.trim())) {
      const paragraph = new Y.XmlElement('paragraph')
      const t = new Y.XmlText()
      t.insert(0, line)
      paragraph.insert(0, [t])
      content.push([paragraph])
    }
    if (init.date) tidyDay(doc, init.date)
  })
  return id
}

/**
 * Dopisuje akapity na końcu treści karty (zatwierdzona zmiana od AI, np. link do biletów).
 * `false` = nie było gdzie dopisać (nie ma karty albo treść jest innego typu) — wtedy ten, kto woła,
 * musi to pokazać, a nie napisać „zastosowano”.
 */
export function appendCardText(doc: Y.Doc, id: string, text: string, now = new Date()): boolean {
  const card = cardMap(doc, id)
  if (!card) return false
  const content = contentOf(card)
  // Treść innego typu (dokument od klienta) — nie ma gdzie dopisać.
  if (!(content instanceof Y.XmlFragment)) return false
  doc.transact(() => {
    for (const line of text.split('\n').filter((l) => l.trim())) {
      const paragraph = new Y.XmlElement('paragraph')
      const t = new Y.XmlText()
      t.insert(0, line)
      paragraph.insert(0, [t])
      content.push([paragraph])
    }
    card.set('updatedAt', now.toISOString())
  })
  return true
}

/** Bloki z tekstem w kolejności `fragmentLines` (blok = element z własnym tekstem), z ich linią. */
function textBlocks(fragment: Y.XmlFragment): { el: Y.XmlFragment | Y.XmlElement; line: string }[] {
  const out: { el: Y.XmlFragment | Y.XmlElement; line: string }[] = []
  const walk = (node: Y.XmlFragment | Y.XmlElement) => {
    let text = ''
    let hasText = false
    for (const child of node.toArray()) {
      if (child instanceof Y.XmlText) {
        hasText = true
        text += textOf(child)
      } else if (child instanceof Y.XmlElement) {
        if (child.nodeName === 'hardBreak') text += ' '
        else walk(child)
      }
    }
    if (hasText && text.trim()) out.push({ el: node, line: text.trim() })
  }
  walk(fragment)
  return out
}

const textOf = (t: Y.XmlText) =>
  (t.toDelta() as { insert: unknown }[])
    .map((op) => (typeof op.insert === 'string' ? op.insert : ''))
    .join('')

/**
 * Podmienia jedną linię treści karty (zatwierdzona zmiana od AI). Linia musi pasować dokładnie (po
 * przycięciu spacji) i tylko raz — inaczej `false` i nic się nie zmienia. Pusty `next` usuwa linię.
 * Gdy blok ma jeden kawałek tekstu, zmieniamy tylko różniący się środek, więc formatowanie reszty
 * linii zostaje.
 */
export function replaceCardLine(
  doc: Y.Doc,
  id: string,
  old: string,
  next: string,
  now = new Date(),
): boolean {
  const card = cardMap(doc, id)
  const content = card && contentOf(card)
  if (!card || !(content instanceof Y.XmlFragment)) return false
  const hits = textBlocks(content).filter((b) => b.line === old.trim())
  const block = hits[0]?.el
  if (hits.length !== 1 || !(block instanceof Y.XmlElement)) return false
  const line = next.trim()
  doc.transact(() => {
    const parts = block.toArray()
    const only = parts.length === 1 && parts[0] instanceof Y.XmlText ? parts[0] : undefined
    if (!line) {
      // Usunięcie: blok razem z pustymi już rodzicami (punkt listy, lista).
      let el: Y.XmlElement = block
      while (el.parent instanceof Y.XmlElement && el.parent.length === 1) el = el.parent
      const parent = el.parent as Y.XmlFragment | Y.XmlElement
      const at = parent.toArray().indexOf(el)
      parent.delete(at, 1)
    } else if (only) {
      const raw = textOf(only)
      const from = raw.indexOf(old.trim())
      const was = old.trim()
      let head = 0
      while (head < was.length && head < line.length && was[head] === line[head]) head++
      let tail = 0
      while (
        tail < was.length - head &&
        tail < line.length - head &&
        was[was.length - 1 - tail] === line[line.length - 1 - tail]
      )
        tail++
      only.delete(from + head, was.length - head - tail)
      only.insert(from + head, line.slice(head, line.length - tail))
    } else {
      block.delete(0, block.length)
      const t = new Y.XmlText()
      t.insert(0, line)
      block.insert(0, [t])
    }
    card.set('updatedAt', now.toISOString())
  })
  return true
}

/** Przenosi kartę na inny dzień; nocleg zachowuje długość. `undefined` = karta bez daty. */
export function moveCardToDay(doc: Y.Doc, id: string, date: string | undefined) {
  const card = cardMap(doc, id)
  if (!card) return
  // Pola wprost z dokumentu: zła data dawała NaN dni i RangeError w addDays przy przenoszeniu.
  const from = card.get('date')
  const end = card.get('endDate')
  const endDate =
    date && isIsoDate(from) && isIsoDate(end) ? addDays(date, daysBetween(from, end)) : undefined
  updateCard(doc, id, { date, endDate })
}

/** Zmienia pola karty; `undefined` usuwa pole (np. wyczyszczona data). `false` = nie ma takiej karty. */
export function updateCard(
  doc: Y.Doc,
  id: string,
  patch: Partial<EditableCardFields>,
  now = new Date(),
): boolean {
  const card = cardMap(doc, id)
  if (!card) return false
  doc.transact(() => {
    const slot = patch.date && patch.date !== card.get('date') && daySlot(doc, patch.date, id)
    const timeBefore = card.get('time')
    const pinnedBefore = Boolean(card.get('pinned'))
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === '') card.delete(key)
      else card.set(key, value)
    }
    if (slot) {
      card.set('x', slot.x)
      card.set('y', slot.y)
    }
    const date = card.get('date') as string | undefined
    const moved = card.get('time') !== timeBefore || Boolean(card.get('pinned')) !== pinnedBefore
    if (date && (slot || moved)) tidyDay(doc, date)
    card.set('updatedAt', now.toISOString())
  })
  return true
}

export function trashCard(doc: Y.Doc, id: string, now = new Date()) {
  const card = cardMap(doc, id)
  if (!card) return
  doc.transact(() => {
    // Karta główna w koszu: miejsce w planie przejmuje najstarszy wariant, a po przywróceniu
    // wyrzucona karta wraca do stosu jako wariant.
    const heir = variantIds(doc, id)[0]
    if (heir) promote(doc, heir, id)
    card.set('deletedAt', now.toISOString())
  })
}

export function restoreCard(doc: Y.Doc, id: string) {
  const card = cardMap(doc, id)
  if (card) doc.transact(() => card.delete('deletedAt'))
}

/**
 * Robi zmianę planu (karty, strzałki, lista pakowania, załączniki) jako jedną transakcję i zwraca jej cofnięcie (pasek „cofnij”). Cofa tylko tę
 * zmianę, nie zmiany drugiej osoby. `dispose` zwalnia nasłuch, gdy cofnięcia już nie będzie.
 */
export function undoable(
  doc: Y.Doc,
  change: () => void,
): { undo: () => void; dispose: () => void } {
  const origin = Symbol('undoable')
  // Karty, strzałki i lista pakowania.
  // Załączniki też: scalanie duplikatów przepisuje plikom `cardId`, a „cofnij” ma to odwrócić.
  const scope = [
    cardsOf(doc),
    doc.getMap('edges'),
    doc.getMap('packing'),
    doc.getMap('attachments'),
  ]
  const manager = new Y.UndoManager(scope, {
    trackedOrigins: new Set([origin]),
    captureTimeout: 0,
  })
  doc.transact(change, origin)
  let done = false
  const dispose = () => {
    if (done) return
    done = true
    manager.destroy()
  }
  return {
    undo: () => {
      if (done) return
      manager.undo()
      dispose()
    },
    dispose,
  }
}

/** Usuwa na stałe karty z kosza starsze niż 30 dni. Zwraca liczbę usuniętych. */
export function purgeTrash(doc: Y.Doc, now = new Date(), days = TRASH_DAYS): number {
  const cards = cardsOf(doc)
  const limit = now.getTime() - days * 86_400_000
  const stale = yMapEntries(cards)
    .filter(([, c]) => {
      const deletedAt = c.get('deletedAt')
      return typeof deletedAt === 'string' && Date.parse(deletedAt) < limit
    })
    .map(([id]) => id)
  if (stale.length) {
    const edges = doc.getMap<Y.Map<unknown>>('edges')
    doc.transact(() => {
      for (const id of stale) cards.delete(id)
      for (const [edgeId, edge] of yMapEntries(edges)) {
        if (
          stale.includes(edge.get('from') as string) ||
          stale.includes(edge.get('to') as string)
        ) {
          edges.delete(edgeId)
        }
      }
    })
  }
  return stale.length
}

// ---------- odczyt ----------

/** Napis z dokumentu albo undefined (pola od klienta mogą mieć dowolny typ). */
export const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

/** Liczba minut z dokumentu: skończona i nie mniejsza niż `min` (inaczej brak pola). */
const minutes = (v: unknown, min = 1): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= min ? v : undefined

/** Miejsce z dokumentu: obiekt z nazwą-napisem, inaczej brak (placeLine, eksport wołają .trim()). */
function place(v: unknown): CardSnapshot['location'] {
  if (!v || typeof v !== 'object') return undefined
  const l = v as Record<string, unknown>
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : undefined)
  return {
    name: str(l.name) ?? '',
    ...(str(l.address) !== undefined && { address: str(l.address) }),
    ...(num(l.lat) !== undefined && { lat: num(l.lat) }),
    ...(num(l.lng) !== undefined && { lng: num(l.lng) }),
    ...(str(l.mapsUrl) !== undefined && { mapsUrl: str(l.mapsUrl) }),
  }
}

/** Linie tekstu treści: każdy blok z tekstem (akapit, nagłówek, punkt listy) to jedna linia. */
export function fragmentLines(fragment: Y.XmlFragment | Y.XmlElement): string[] {
  // Karta bez treści (pole `content` od klienta innego typu) nie może wywrócić readCards.
  if (!(fragment instanceof Y.XmlFragment)) return []
  const lines: string[] = []
  const walk = (node: Y.XmlFragment | Y.XmlElement) => {
    let text = ''
    let hasText = false
    for (const child of node.toArray()) {
      if (child instanceof Y.XmlText) {
        hasText = true
        for (const op of child.toDelta() as { insert: unknown }[]) {
          if (typeof op.insert === 'string') text += op.insert
        }
      } else if (child instanceof Y.XmlElement) {
        if (child.nodeName === 'hardBreak') text += ' '
        else walk(child)
      }
    }
    if (hasText) lines.push(text.trim())
  }
  walk(fragment)
  return lines.filter(Boolean)
}

/** Stare karty: „zaliczone” to rzecz załatwiona, a status „pomysł” już nie istnieje. */
function currentStatus(status: string | undefined): CardStatus | undefined {
  if (status === 'done') return 'booked'
  return CARD_STATUSES.find((s) => s === status)
}

export function readCard(id: string, card: CardMap): CardSnapshot {
  const fields = Object.fromEntries(
    [...card.entries()].filter(([key]) => key !== 'content'),
  ) as CardFields
  const lines = fragmentLines(contentOf(card))
  const [title = '', ...rest] = lines
  const preview = rest.map(withoutAmounts).filter(Boolean).join(' · ')
  return {
    ...fields,
    // Typ z dokumentu (od klienta): nieznany wywracał eksport i etykiety (CARD_TYPE_LABELS[typ]).
    type: CARD_TYPES.includes(fields.type) ? fields.type : 'note',
    // Pola sortowane przez localeCompare: nie-napis z dokumentu wywracałby Listę, eksport i czat.
    createdAt: str(fields.createdAt) ?? '',
    // Zły format daty/godziny dawał „NaN:NaN” w dojazdach, a Temporal w workerze go odrzucał.
    date: isIsoDate(fields.date) ? fields.date : undefined,
    endDate: isIsoDate(fields.endDate) ? fields.endDate : undefined,
    time: isIsoTime(fields.time) ? fields.time : undefined,
    endTime: isIsoTime(fields.endTime) ? fields.endTime : undefined,
    updatedAt: str(fields.updatedAt) ?? '',
    deletedAt: str(fields.deletedAt),
    variantOf: str(fields.variantOf),
    x: coord(fields.x) ?? 0,
    y: coord(fields.y) ?? 0,
    w: coord(fields.w) ?? CARD_SIZE.w,
    h: coord(fields.h) ?? CARD_SIZE.h,
    durationMin: minutes(fields.durationMin),
    arriveEarlyMin: minutes(fields.arriveEarlyMin, 0),
    location: place(fields.location),
    destination: place(fields.destination),
    status: currentStatus(fields.status as string | undefined),
    attachmentIds: fields.attachmentIds ?? [],
    pinned: fields.pinned ?? false,
    id,
    title,
    preview: preview.length > 160 ? `${preview.slice(0, 159)}…` : preview,
    amounts: parseAmounts(lines.join('\n')),
  }
}

export function readCards(doc: Y.Doc): CardSnapshot[] {
  const cards = yMapEntries(cardsOf(doc)).map(([id, card]) => readCard(id, card))
  // Wariant bez żywej karty głównej (np. po równoczesnych zmianach) wraca do pomysłów, nie znika.
  const mains = new Set(cards.filter((c) => !c.deletedAt && !c.variantOf).map((c) => c.id))
  return cards.map((c) =>
    c.variantOf && !mains.has(c.variantOf) ? { ...c, variantOf: undefined } : c,
  )
}

// ---------- warianty ----------

/** Żywe warianty karty, od najstarszego. */
function variantIds(doc: Y.Doc, mainId: string): string[] {
  return yMapEntries(cardsOf(doc))
    .filter(([, c]) => c.get('variantOf') === mainId && !c.get('deletedAt'))
    .sort(([, a], [, b]) =>
      (str(a.get('createdAt')) ?? '').localeCompare(str(b.get('createdAt')) ?? ''),
    )
    .map(([id]) => id)
}

/** Wariant zajmuje miejsce karty głównej w planie, a ona i reszta stają się jego wariantami. */
function promote(doc: Y.Doc, id: string, mainId: string) {
  const card = cardMap(doc, id)
  const main = cardMap(doc, mainId)
  if (!card || !main) return
  for (const key of ['date', 'endDate', 'x', 'y']) {
    if (main.has(key)) card.set(key, main.get(key))
    else card.delete(key)
  }
  for (const key of ['date', 'endDate', 'variantChosen']) main.delete(key)
  for (const other of yMapValues(cardsOf(doc))) {
    if (other.get('variantOf') === mainId) other.set('variantOf', id)
  }
  main.set('variantOf', id)
  card.delete('variantOf')
}

/** Karta staje się wariantem innej: traci dzień, a jej własne warianty idą razem z nią. */
export function addVariant(doc: Y.Doc, id: string, target: string, now = new Date()) {
  const cards = cardsOf(doc)
  const mainId = str(cardMap(doc, target)?.get('variantOf')) ?? target
  const card = cardMap(doc, id)
  const main = cardMap(doc, mainId)
  if (!card || !main || id === mainId) return
  doc.transact(() => {
    for (const other of yMapValues(cards)) {
      if (other.get('variantOf') === id) other.set('variantOf', mainId)
    }
    for (const key of ['date', 'endDate', 'variantChosen']) card.delete(key)
    if (!card.get('time') && main.get('time')) card.set('time', main.get('time'))
    card.set('variantOf', mainId)
    card.set('updatedAt', now.toISOString())
    // Nowa opcja znów otwiera wybór.
    main.delete('variantChosen')
  })
}

/** Wybór: karta przejmuje miejsce w planie, a kolumna dnia układa się wg jej godziny. */
export function chooseVariant(doc: Y.Doc, id: string, now = new Date()) {
  const card = cardMap(doc, id)
  if (!card) return
  doc.transact(() => {
    const mainId = card.get('variantOf') as string | undefined
    if (mainId) promote(doc, id, mainId)
    card.set('variantChosen', true)
    card.set('updatedAt', now.toISOString())
    const date = card.get('date') as string | undefined
    if (date) tidyDay(doc, date)
  })
}

/** „Do pomysłów”: karta bez dnia i nieprzypięta (inaczej nie trafi do drawera); wariant wychodzi ze stosu. */
export function moveToIdeas(doc: Y.Doc, id: string, now = new Date()) {
  const card = cardMap(doc, id)
  if (!card) return
  doc.transact(() => {
    if (card.get('variantOf')) detachVariant(doc, id, now)
    else moveCardToDay(doc, id, undefined)
    for (const key of ['pinned', 'aiDraft', 'skipped']) card.delete(key)
    card.set('updatedAt', now.toISOString())
  })
}

/** Wyjmuje wariant ze stosu: wraca do pomysłów. */
export function detachVariant(doc: Y.Doc, id: string, now = new Date()) {
  const card = cardMap(doc, id)
  const mainId = card?.get('variantOf') as string | undefined
  if (!card || !mainId) return
  doc.transact(() => {
    card.delete('variantOf')
    card.set('updatedAt', now.toISOString())
    if (!variantIds(doc, mainId).length) cardMap(doc, mainId)?.delete('variantChosen')
  })
}

// ---------- Lista ----------

export type DayGroup = { date: string; dayIndex?: number; cards: CardSnapshot[] }
export type ListGroups = {
  pinned: CardSnapshot[]
  days: DayGroup[]
  /** Szkice z importu bez dnia: czekają na zatwierdzenie, więc nie są pomysłami. */
  drafts: CardSnapshot[]
  ideas: CardSnapshot[]
  trash: CardSnapshot[]
}

function byTimeThenCreated(a: CardSnapshot, b: CardSnapshot): number {
  // Karty bez godziny (na cały dzień) przed kartami z godziną.
  const ta = a.time ?? ''
  const tb = b.time ?? ''
  if (ta !== tb) return ta < tb ? -1 : 1
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
}

/**
 * Grupy Listy: przypięte bez dnia na górze (przypięte z dniem zostają w swoim dniu), potem dni (wszystkie dni wyjazdu, także puste, plus dni spoza
 * zakresu, w których są karty), szkice bez dnia i pomysły. Karty z kosza osobno.
 */
export function groupCardsByDay(
  cards: CardSnapshot[],
  trip: { startDate?: string | null; endDate?: string | null } = {},
): ListGroups {
  // Warianty nie są punktami planu; widać je przy karcie głównej.
  const live = cards.filter((c) => !c.deletedAt && !c.variantOf)
  const trash = cards
    .filter((c) => c.deletedAt)
    .sort((a, b) => ((a.deletedAt ?? '') < (b.deletedAt ?? '') ? 1 : -1))
  const pinned = live.filter((c) => c.pinned && !c.date).sort(byTimeThenCreated)
  const rest = live.filter((c) => !(c.pinned && !c.date))

  const byDate = new Map<string, CardSnapshot[]>()
  if (trip.startDate) {
    for (const d of dateRange(trip.startDate, trip.endDate ?? trip.startDate)) byDate.set(d, [])
  }
  const drafts: CardSnapshot[] = []
  const ideas: CardSnapshot[] = []
  for (const card of rest) {
    if (!card.date) {
      ;(card.aiDraft ? drafts : ideas).push(card)
      continue
    }
    const list = byDate.get(card.date) ?? []
    list.push(card)
    byDate.set(card.date, list)
  }

  const days = [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, list]) => ({
      date,
      dayIndex: dayIndexOf(date, trip.startDate, trip.endDate),
      cards: list.sort(byTimeThenCreated),
    }))

  return {
    pinned,
    days,
    drafts: drafts.sort(byTimeThenCreated),
    ideas: ideas.sort(byTimeThenCreated),
    trash,
  }
}

/** Numer dnia wyjazdu (1 = pierwszy dzień) albo undefined poza zakresem. */
export function dayIndexOf(
  date: string,
  start?: string | null,
  end?: string | null,
): number | undefined {
  if (!start) return undefined
  const last = end ?? start
  if (date < start || date > last) return undefined
  return dateRange(start, date).length
}

/**
 * Dzień poza wyjazdem (ostrzeżenie „● poza datami wyjazdu” na Tablicy i Liście): tylko gdy wyjazd ma
 * datę początku, a dzień nie ma numeru dnia wyjazdu.
 */
export function outsideTrip(date: string, start?: string | null, end?: string | null): boolean {
  return Boolean(start) && dayIndexOf(date, start, end) === undefined
}

/** Noc noclegu obejmuje dzień `date`, gdy date ∈ [start, endDate). */
export function staysOver(card: CardSnapshot, date: string): boolean {
  if (card.type !== 'stay' || !card.date) return false
  const end = card.endDate ?? addDays(card.date, 1)
  return card.date <= date && date < end
}
