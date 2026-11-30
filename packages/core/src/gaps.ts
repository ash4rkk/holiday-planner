import { type CardLocation, type CardSnapshot, spanMin } from './cards'
import { addDays } from './dates'
import { distanceKm, hasCoords, type LatLng } from './maps'
import type { TravelMode } from './route-plan'
import { staysOver } from './trip-doc'

// Przerwy między kartami dnia: czy się nakładają i czy jest sens sprawdzać dojazd.

export type DayGap = {
  /** Stałe id odcinka; `start` i `end` to dojazd z noclegu i powrót. */
  id: string
  kind: 'start' | 'between' | 'end'
  from?: string
  to?: string
  /** Minuty między końcem jednej a startem drugiej karty; ujemne = nakładają się. */
  freeMin?: number
  /** Koniec pierwszej karty (HH:MM) — wcześniej nie wyjdziecie. */
  leaveAt?: string
  /** Start następnej karty (HH:MM) — wtedy trzeba być na miejscu. */
  arriveBy?: string
  /** Skąd dokąd, gdy obie karty mają miejsce i dojazd ma sens. */
  route?: { from: LatLng; to: LatLng }
  /** Miejsca za daleko na dojazd (lot, pociąg dalekobieżny): bez trasy, z podpowiedzią karty transportu. */
  far?: boolean
  /** Tryb dojazdu ustawiony na karcie docelowej (`modeCardId`); bez niego tryb wyjazdu. */
  mode?: TravelMode
  /** Karta, na której zapisuje się tryb tego odcinka (docelowa, przy powrocie nocleg). */
  modeCardId?: string
  /** O tyle minut przed godziną karty trzeba być na miejscu; `arriveBy` już to uwzględnia. */
  earlyMin?: number
  /**
   * Godzina odcinka wypada w innym dniu niż dzień kart: +1 = powrót po północy, -1 = trzeba być
   * na miejscu jeszcze poprzedniego wieczoru (zapas przed nocnym lotem).
   */
  dayOffset?: number
}

/** Dalej niż tyle (w linii prostej) to już nie dojazd, tylko podróż: lot albo pociąg dalekobieżny. */
export const FAR_LEG_KM = 500

/** Domyślny zapas przed odlotem i przed innym transportem (pociąg, autobus, prom). */
export const FLIGHT_EARLY_MIN = 120
export const TRANSPORT_EARLY_MIN = 15

const FLIGHT =
  /(^|[^\p{L}])(lot|samolot|lotnisk\p{L}*|airport|aeroport\p{L}*|aéroport|aeropuerto|flughafen|flight)(?![\p{L}])/iu

/** Ile minut przed kartą trzeba być na miejscu: z karty albo domyślnie (lot 2 h, transport 15 min). */
export function arriveEarlyMin(
  c: Pick<CardSnapshot, 'type' | 'title' | 'location' | 'arriveEarlyMin'>,
): number {
  if (c.arriveEarlyMin !== undefined) return Math.max(0, c.arriveEarlyMin)
  if (c.type !== 'transport') return 0
  return FLIGHT.test(`${c.title ?? ''} ${c.location?.name ?? ''}`)
    ? FLIGHT_EARLY_MIN
    : TRANSPORT_EARLY_MIN
}

/** Trasa odcinka albo znacznik „za daleko”; dalekich miejsc nie pytamy ani Google, ani OSRM. */
function withRoute(gap: DayGap, from?: LatLng, to?: LatLng): DayGap {
  if (!from || !to) return gap
  if (distanceKm(from, to) > FAR_LEG_KM) gap.far = true
  else gap.route = { from, to }
  return gap
}

function withMode(gap: DayGap, card?: CardSnapshot): DayGap {
  if (!card) return gap
  gap.modeCardId = card.id
  if (card.arriveMode) gap.mode = card.arriveMode
  return gap
}

const minutes = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}
// Pełne minuty: ułamkowy czas trwania z dokumentu dałby „10:30.5”, którego Temporal nie przyjmie.
const clock = (raw: number) => {
  const total = Math.round(raw)
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

const point = (l?: CardLocation): LatLng | undefined =>
  l?.lat !== undefined && l.lng !== undefined ? { lat: l.lat, lng: l.lng } : undefined

/** Skąd rusza się po karcie: po transporcie z jego celu, inaczej z miejsca karty. */
const departurePoint = (c: CardSnapshot) =>
  c.type === 'transport' ? point(c.destination) : point(c.location)

const timedCards = (cards: CardSnapshot[]) =>
  cards
    .filter((c) => c.time && c.type !== 'stay' && !c.deletedAt)
    .sort((a, b) => (a.time as string).localeCompare(b.time as string))

const endOf = (c: CardSnapshot) => minutes(c.time as string) + (spanMin(c) ?? 0)

/**
 * Pary kolejnych kart dnia z godziną. Noclegi pomijamy (trwają kilka dni). Lot czy pociąg bez pola
 * „dokąd” ma tylko miejsce startu, więc po nim zostaje samo nakładanie się.
 * Brak czasu trwania = 0 minut, czyli ostrzeżenie tylko przy naprawdę niemożliwym układzie.
 */
export function dayGaps(cards: CardSnapshot[]): DayGap[] {
  const timed = timedCards(cards)
  return timed.slice(1).map((to, i) => {
    const from = timed[i] as CardSnapshot
    const end = endOf(from)
    const early = arriveEarlyMin(to)
    const gap: DayGap = {
      id: `${from.id}>${to.id}`,
      kind: 'between',
      from: from.id,
      to: to.id,
      freeMin: minutes(to.time as string) - early - end,
      leaveAt: clock(end),
      arriveBy: shiftClock(to.time as string, -early),
      ...(early ? { earlyMin: early } : {}),
      ...(minutes(to.time as string) < early ? { dayOffset: -1 } : {}),
    }
    return withMode(withRoute(gap, departurePoint(from), point(to.location)), to)
  })
}

/** Odcinki całego dnia: z noclegu do pierwszej karty, między kartami, powrót do noclegu. */
export function dayLegs(cards: CardSnapshot[], date: string): DayGap[] {
  // Pominięte karty nie biorą udziału w dojazdach.
  const live = cards.filter((c) => !c.deletedAt && !c.skipped)
  const day = live.filter((c) => c.date === date)
  const timed = timedCards(day)
  const legs = dayGaps(day)
  const stays = live.filter((c) => c.type === 'stay' && hasCoords(c))
  const morning = stays.find((s) => staysOver(s, addDays(date, -1)))
  const night = stays.find((s) => staysOver(s, date))
  const first = timed[0]
  const last = timed.at(-1)

  const home = point(morning?.location)
  const firstStop = point(first?.location)
  if (first && home && firstStop) {
    const early = arriveEarlyMin(first)
    const start: DayGap = {
      id: `start>${first.id}`,
      kind: 'start',
      to: first.id,
      arriveBy: shiftClock(first.time as string, -early),
      ...(early ? { earlyMin: early } : {}),
      ...(minutes(first.time as string) < early ? { dayOffset: -1 } : {}),
    }
    legs.unshift(withMode(withRoute(start, home, firstStop), first))
  }
  const bed = point(night?.location)
  const lastStop = last && departurePoint(last)
  if (last && bed && lastStop) {
    const end: DayGap = {
      id: `${last.id}>end`,
      kind: 'end',
      from: last.id,
      leaveAt: clock(endOf(last)),
      ...(endOf(last) >= 1440 ? { dayOffset: Math.floor(endOf(last) / 1440) } : {}),
    }
    legs.push(withMode(withRoute(end, lastStop, bed), night))
  }
  return legs
}

/** Start następnej karty dnia; karta bez czasu trwania trwa właśnie do niego. */
export function nextStart(
  card: Pick<CardSnapshot, 'date' | 'time'>,
  cards: CardSnapshot[],
): string | undefined {
  if (!card.date || !card.time) return undefined
  const time = card.time
  return timedCards(cards.filter((c) => c.date === card.date)).find(
    (c) => (c.time as string) > time,
  )?.time
}

/**
 * Czy karta jest już za nami: minął jej dzień albo dziś skończyła się jej pora. Karta bez czasu
 * trwania jest otwarta: trwa do startu następnej (`next`), a bez następnej do końca dnia.
 */
export function cardIsPast(
  card: Pick<CardSnapshot, 'date' | 'endDate' | 'time' | 'durationMin'> &
    Partial<Pick<CardSnapshot, 'type' | 'endTime'>>,
  now: { date: string; time: string },
  next?: string,
): boolean {
  const last = card.endDate ?? card.date
  if (!last) return false
  if (last !== now.date) return last < now.date
  // Nocny przejazd: dziś liczy się już tylko przyjazd.
  if (card.endDate && card.endDate !== card.date && card.type === 'transport' && card.endTime)
    return card.endTime <= now.time
  if (card.endDate || !card.time) return false
  const span = spanMin(card)
  if (span === undefined) return next !== undefined && next <= now.time
  return minutes(card.time) + span <= minutes(now.time)
}

/** Typowy postój na karcie, gdy nie wiadomo, ile potrwa. */
export const TYPICAL_STAY_MIN = 60
/** Margines po końcu karty: spóźnienia i zmiany po drodze, kiedy dojazd jeszcze się przydaje. */
const LEG_GRACE_MIN = 30

/**
 * Czy dojazd można schować: minął jego dzień albo karta docelowa skończyła się z marginesem.
 * Sam start karty to za mało: możecie się spóźniać i dopiero tam jechać.
 */
export function legIsPast(
  leg: Pick<DayGap, 'to'>,
  date: string,
  now: { date: string; time: string },
  cards: CardSnapshot[],
): boolean {
  if (date !== now.date) return date < now.date
  const to = cards.find((c) => c.id === leg.to)
  if (!to?.time) return false
  const end = minutes(to.time) + (spanMin(to) ?? TYPICAL_STAY_MIN)
  return minutes(now.time) >= end + LEG_GRACE_MIN
}

/** Godzina przesunięta o minuty (HH:MM). */
export function shiftClock(time: string, delta: number): string {
  // Podwójne modulo: przesunięcie o więcej niż dobę wstecz (np. własny zapas karty) też daje HH:MM.
  return clock((((minutes(time) + delta) % 1440) + 1440) % 1440)
}

/** Godzina zaokrąglona w górę do 5 minut — podpowiedź przy upuszczeniu karty na dzień. */
export function roundClock(time: string): string {
  return clock(Math.min(Math.ceil(minutes(time) / 5) * 5, 1435))
}

/** Kiedy będziecie na miejscu, ruszając teraz: z odjazdu z rozkładu albo od razu. */
export function arrivalClock(plan: { minutes: number; departAt?: string }, now: string): string {
  return shiftClock(plan.departAt ?? now, plan.minutes)
}

/** Spóźnienie wobec godziny karty; ujemne = zapas. Różnice ponad pół doby to przejście przez północ. */
export function lateBy(arrival: string, cardTime: string): number {
  const diff = minutes(arrival) - minutes(cardTime)
  if (diff > 720) return diff - 1440
  if (diff < -720) return diff + 1440
  return diff
}

/** Ile minut brakuje, żeby zdążyć: wyjście z zapasem wobec końca poprzedniej karty. */
export function legShortfall(
  leg: DayGap,
  plan: { minutes: number; departAt?: string },
  bufferMin: number,
): number | undefined {
  if (leg.leaveAt === undefined || leg.arriveBy === undefined) return undefined
  return minutes(leg.leaveAt) - latestLeave(leg.arriveBy, plan, bufferMin)
}

/** Ostatnia chwila na wyjście, żeby zdążyć: z rozkładu, z czasu dojazdu albo sam zapas. */
function latestLeave(
  arriveBy: string,
  plan: { minutes: number; departAt?: string } | null | undefined,
  bufferMin: number,
): number {
  if (plan?.departAt) return minutes(plan.departAt) - bufferMin
  return minutes(arriveBy) - (plan?.minutes ?? 0) - bufferMin
}

/** Do kiedy można zostać na kartach bez czasu trwania (id karty → HH:MM). */
export function stayTimes(
  cards: CardSnapshot[],
  legs: DayGap[],
  plans: Record<string, { minutes: number; departAt?: string } | null>,
  bufferMin: number,
): Map<string, string> {
  const times = new Map<string, string>()
  for (const leg of legs) {
    const card = cards.find((c) => c.id === leg.from)
    if (!card?.time || spanMin(card) !== undefined || !leg.arriveBy) continue
    const latest = latestLeave(leg.arriveBy, plans[leg.id], bufferMin)
    if (latest <= minutes(card.time)) continue
    // Bez znanego dojazdu to tylko górna granica: sam zapas przed następną kartą.
    times.set(card.id, `${clock(latest)}${plans[leg.id] ? '' : ' · bez dojazdu'}`)
  }
  return times
}
