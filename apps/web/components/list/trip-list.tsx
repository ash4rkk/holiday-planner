'use client'

import {
  CARD_STATUS_LABELS,
  CARD_STATUSES,
  CARD_TYPE_LABELS,
  CARD_TYPES,
  type CardSnapshot,
  type CardStatus,
  type CardType,
  cardIsPast,
  createCard,
  type DayGap,
  dayLegs,
  formatDayHeader,
  formatShortDate,
  groupCardsByDay,
  legIsPast,
  moveCardToDay,
  moveToIdeas,
  nextStart,
  openingStale,
  placeLine,
  restoreCard,
  type Sky,
  stayTimes,
  todayLocal,
  variantsByMain,
} from '@planer/core'
import {
  ArrowRightToLine,
  Clock3,
  History,
  Lightbulb,
  Luggage,
  Plus,
  WandSparkles,
} from 'lucide-react'
import Link from 'next/link'
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { AddButton } from '@/components/add-button'
import { askChat, ChatButton } from '@/components/ai/chat-panel'
import { DraftReview, ImportRunner, ImportStatus } from '@/components/ai/import-ui'
import { DayTotal } from '@/components/amounts'
import { CARD_PANEL_WIDTH, CardSheet } from '@/components/card/card-sheet'
import { CardTile } from '@/components/card/card-tile'
import { DayTravelSummary, LegRow } from '@/components/card/leg-row'
import { StatusMark } from '@/components/card/status-mark'
import { TimeCell } from '@/components/card/time-cell'
import { TYPE_STYLE } from '@/components/card/type-style'
import { SearchButton } from '@/components/search/search-button'
import { TicketsButton } from '@/components/tickets/tickets'
import { TopBar, TRIPS_BACK } from '@/components/top-bar'
import { TripMenu, TripTitle } from '@/components/trip-menu'
import { SessionBanner, TripStatus } from '@/components/trip-status'
import { buttonClass, cx, SectionLabel } from '@/components/ui'
import { DayWeather, RainPlanB, useDaySkies } from '@/components/weather'
import { enqueueImport, runImports } from '@/lib/ai-import'
import { countByCard } from '@/lib/attachment-counts'
import { createFromTemplate } from '@/lib/card-templates'
import { useExit } from '@/lib/exit'
import { pasteAsCard } from '@/lib/place-card'
import { withUndo } from '@/lib/undo'
import { useCardSheet } from '@/lib/use-card-sheet'
import { useDayPlans } from '@/lib/use-day-plans'
import { useDismiss } from '@/lib/use-dismiss'
import { openPacking } from '@/lib/use-packing-drawer'
import { useScrollMemory } from '@/lib/use-scroll-memory'
import { useTripNow } from '@/lib/use-trip-now'
import { useWide } from '@/lib/use-wide'
import { scrollKey } from '@/lib/view-position'
import { useAttachments, useCards, useSettledCards, useTrip } from '@/lib/yjs/trip-doc'
import { VariantCarousel } from './variant-carousel'

const HOLD_HINT_KEY = 'planer-hint-hold'

const weekdayFmt = new Intl.DateTimeFormat('pl-PL', { weekday: 'long', timeZone: 'UTC' })
const monthFmt = new Intl.DateTimeFormat('pl-PL', { month: 'long', timeZone: 'UTC' })
/** „czwartek” i „listopad” do nagłówka dnia (data ISO, bez przesunięć strefy). */
const weekdayLong = (date: string) => weekdayFmt.format(new Date(`${date}T12:00:00Z`))
const monthName = (date: string) => monthFmt.format(new Date(`${date}T12:00:00Z`))

export function TripList() {
  const { trip, doc, ready, templates } = useTrip()
  useScrollMemory(scrollKey(trip.id, 'list'))
  // Waluta główna wyjazdu (pierwsza z listy); bez walut — same złotówki.
  const main = trip.currencies[0] ?? 'PLN'
  const { openId, isNew, open, close } = useCardSheet()
  // Pisanie w otwartej karcie ma pierwszeństwo; widok pod nią nadąża chwilę później.
  const cards = useSettledCards(Boolean(openId))
  const attachments = useAttachments()
  const fileCounts = useMemo(() => countByCard(attachments), [attachments])
  const wide = useWide()
  const [types, setTypes] = useState<Set<CardType>>(new Set())
  const [statuses, setStatuses] = useState<Set<CardStatus>>(new Set())
  const [showTrash, setShowTrash] = useState(false)
  const [moving, setMoving] = useState<CardSnapshot | null>(null)
  const today = todayLocal()
  const now = useTripNow()
  // Dni z odsłoniętymi minionymi dojazdami (ikona w nagłówku dnia).
  const [pastShown, setPastShown] = useState<Set<string>>(() => new Set())

  // Po wejściu na Listę w trakcie wyjazdu: od razu dzisiejszy dzień. Raz na wejście — router trzyma
  // widok w <Activity>, więc efekt rusza od nowa po powrocie z innego widoku, a nie przy każdej
  // zmianie kart. Z otwartą kartą (`?card=`) nie przewijamy, żeby nie ruszać tła pod arkuszem.
  const listRef = useRef<HTMLElement>(null)
  const scrolledToToday = useRef(false)
  // Tuż po wczytaniu dni są jeszcze puste, a strona za krótka, żeby przewinąć — czekamy, aż karty
  // się narysują.
  const drawn = ready && cards.length > 0
  useEffect(() => {
    if (!drawn || scrolledToToday.current) return
    scrolledToToday.current = true
    const day = listRef.current?.querySelector<HTMLElement>(`[data-day="${today}"]`)
    if (day && !new URLSearchParams(window.location.search).has('card'))
      // Klatka później: router po nawigacji sam ustawia przewinięcie na górę.
      requestAnimationFrame(() => day.scrollIntoView({ block: 'start' }))
    return () => {
      scrolledToToday.current = false
    }
  }, [drawn, today])
  // Przytrzymanie karty niczym się nie zdradza, więc raz o nim mówimy.
  const [hint, setHint] = useState(false)
  useEffect(() => {
    try {
      setHint(!localStorage.getItem(HOLD_HINT_KEY))
    } catch {}
  }, [])
  const hideHint = () => {
    setHint(false)
    try {
      localStorage.setItem(HOLD_HINT_KEY, '1')
    } catch {}
  }

  const filtered = useMemo(
    () =>
      cards.filter(
        (c) =>
          (!types.size || types.has(c.type)) &&
          (!statuses.size || (c.status && statuses.has(c.status))),
      ),
    [cards, types, statuses],
  )
  const groups = useMemo(() => groupCardsByDay(filtered, trip), [filtered, trip])
  const variants = useMemo(() => variantsByMain(cards), [cards])

  const add = (date?: string) => {
    const id = createCard(doc, { type: 'note', ...(date && { date }) })
    open(id, true)
  }

  const toggle = <T,>(set: Set<T>, value: T, update: (s: Set<T>) => void) => {
    const next = new Set(set)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    update(next)
  }

  const tile = (c: CardSnapshot, stayUntil?: string, inDay?: boolean, sky?: Sky) => (
    <CardTile
      key={c.id}
      card={c}
      files={fileCounts.get(c.id)}
      variants={variants.get(c.id)?.length}
      stayUntil={stayUntil}
      sky={sky}
      inDay={inDay}
      onOpen={() => open(c.id)}
      // Wariant nie ma własnego dnia, więc nie ma czego przenosić.
      onHold={
        c.variantOf
          ? undefined
          : () => {
              hideHint()
              setMoving(c)
            }
      }
    />
  )
  const live = cards.filter((c) => !c.deletedAt).length
  const ideaCount = cards.filter((c) => !c.deletedAt && !c.date && !c.variantOf).length
  const filtering = types.size > 0 || statuses.size > 0
  const shown = filtered.filter((c) => !c.deletedAt).length

  return (
    <>
      {/* Pod otwartym arkuszem lista jest nieaktywna (fokus i czytniki ekranu zostają w arkuszu). */}
      <main
        ref={listRef}
        inert={!!openId && !wide}
        className={cx(
          'mx-auto flex max-w-xl flex-col gap-1',
          wide && 'transition-[margin] duration-200 motion-reduce:transition-none',
        )}
        // Na szerokim ekranie lista stoi na środku; panel karty przesuwa ją tylko o tyle, ile ją
        // zasłania. Prawy margines zawsze wprost (nie auto), żeby przesunięcie było płynne.
        style={
          wide
            ? {
                marginRight: `max(${openId ? CARD_PANEL_WIDTH : 0}px, calc((100% - 36rem) / 2))`,
              }
            : undefined
        }
      >
        <TopBar
          title={<TripTitle />}
          back={TRIPS_BACK}
          morph={`trip-${trip.id}`}
          menu={<TripMenu />}
          actions={
            <>
              <SearchButton onOpenCard={(id) => open(id)} />
              <ChatButton onOpenCard={(id) => open(id)} />
              <TripStatus />
            </>
          }
        />

        <SessionBanner />

        <div
          className="island relative mt-1 flex items-center overflow-x-auto p-1 [&>:first-child]:ml-auto [&>:last-child]:mr-auto"
          role="group"
          aria-label="filtry"
        >
          {CARD_TYPES.map((t) => {
            const Icon = TYPE_STYLE[t].icon
            return (
              <FilterChip
                key={t}
                label={CARD_TYPE_LABELS[t]}
                on={types.has(t)}
                onClick={() => toggle(types, t, setTypes)}
              >
                <Icon
                  className={cx('size-5', !types.has(t) && TYPE_STYLE[t].text)}
                  aria-hidden="true"
                  strokeWidth={1.8}
                />
              </FilterChip>
            )
          })}
          <span className="mx-1 h-6 w-px shrink-0 bg-line" />
          {CARD_STATUSES.map((s) => (
            <FilterChip
              key={s}
              label={CARD_STATUS_LABELS[s]}
              on={statuses.has(s)}
              onClick={() => toggle(statuses, s, setStatuses)}
            >
              <StatusMark status={s} />
            </FilterChip>
          ))}
        </div>

        {filtering && (
          <p className="flex items-center gap-2 px-3 text-xs text-subtle">
            <span className="flex-1">
              {shown ? `pokazane ${shown} z ${live}` : '● żadna karta nie pasuje do filtrów'}
            </span>
            <button
              type="button"
              onClick={() => {
                setTypes(new Set())
                setStatuses(new Set())
              }}
              className="min-h-11 px-2 font-bold text-accent not-italic"
            >
              wyczyść filtry
            </button>
          </p>
        )}

        {hint && live > 1 && !filtering && (
          <p className="flex items-center gap-2 px-3 text-xs text-subtle">
            <span className="flex-1">● przytrzymaj kartę, żeby przenieść ją na inny dzień</span>
            <button
              type="button"
              onClick={hideHint}
              className="min-h-11 px-2 font-bold text-accent not-italic"
            >
              rozumiem
            </button>
          </p>
        )}

        {ready && live === 0 && (
          <section className="island pop-in flex flex-col items-center gap-2 p-6 text-center">
            <span className="flex size-16 items-center justify-center rounded-full border border-dashed border-subtle text-subtle">
              <Luggage className="size-7" aria-hidden="true" strokeWidth={1.5} />
            </span>
            <p className="font-bold">pusty plan</p>
            <p className="text-sm text-muted">dodaj pierwszą kartę albo wklej link z Map Google</p>
            <button type="button" onClick={() => add()} className={buttonClass('primary', 'mt-1')}>
              + pierwsza karta
            </button>
          </section>
        )}

        {groups.pinned.length > 0 && (
          <section className="flex flex-col gap-1">
            <SectionLabel>⌖ przypięte</SectionLabel>
            {groups.pinned.map((c) => tile(c))}
          </section>
        )}

        {/* Do wczytania dokumentu z telefonu: kształt dni zamiast pustych nagłówków, które potem
            wypełniłyby się kartami naraz. */}
        {!ready && (
          <div aria-busy="true" aria-label="ładowanie planu" className="flex flex-col gap-1">
            {[0, 1].map((d) => (
              <div key={d} className="flex flex-col gap-1">
                <div className="mt-3 ml-3 h-4 w-40 animate-pulse rounded-small bg-raised motion-reduce:animate-none" />
                <div className="island h-16 animate-pulse motion-reduce:animate-none" />
                <div className="island h-16 animate-pulse motion-reduce:animate-none" />
              </div>
            ))}
          </div>
        )}

        {ready &&
          groups.days.map((day) => {
            // Przy filtrach puste dni tylko zajmują miejsce.
            if (filtering && !day.cards.length) return null
            const isToday = day.date === today
            const pastLegs = now
              ? dayLegs(cards, day.date).filter((l) => legIsPast(l, day.date, now, day.cards))
                  .length
              : 0
            const showingPast = pastShown.has(day.date)
            return (
              <section
                key={day.date}
                data-day={day.date}
                className="flex flex-col gap-1"
                aria-label={formatDayHeader(day.date)}
              >
                {/* Nagłówek jak w kalendarzu: duży numer dnia, dzień tygodnia, linia pod spodem. */}
                <div className="flex items-start gap-2.5 pt-7 pl-3">
                  <span
                    className={cx(
                      'pt-0.5 text-3xl leading-none font-bold tabular-nums',
                      isToday && 'text-accent',
                    )}
                    aria-hidden="true"
                  >
                    {Number(day.date.slice(8))}
                  </span>
                  {/* Dwa wiersze, żeby nazwa dnia się nie ucinała: dzień tygodnia z miesiącem,
                      pod nim pogoda | suma i „plan B?”. Ikony dnia zostają z prawej. */}
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2 leading-tight">
                      <h2 className={cx('text-sm font-bold', isToday && 'text-accent')}>
                        <span className="sr-only">{formatDayHeader(day.date)}</span>
                        <span aria-hidden="true">{weekdayLong(day.date)}</span>
                      </h2>
                      <span className="text-xs text-subtle">
                        {[
                          monthName(day.date),
                          isToday && 'dziś',
                          day.dayIndex && `dzień ${day.dayIndex}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 empty:hidden">
                      {/* Pogoda | suma dnia: kreska tylko między tym, co jest. */}
                      <span className="flex shrink-0 items-center gap-2 empty:hidden [&>*+*]:border-sel [&>*+*]:border-l [&>*+*]:pl-2">
                        <DayWeather date={day.date} cards={cards} className="shrink-0" />
                        <DayTotal cards={day.cards} mainCurrency={main} />
                      </span>
                      <RainPlanB date={day.date} cards={day.cards} />
                    </div>
                  </div>
                  {/* Minione dojazdy są schowane; ikona z liczbą je odsłania (po zmianie planu w trasie). */}
                  {pastLegs > 0 && (
                    <button
                      type="button"
                      onClick={() => toggle(pastShown, day.date, setPastShown)}
                      aria-pressed={showingPast}
                      aria-label={
                        showingPast
                          ? 'ukryj minione dojazdy'
                          : `pokaż minione dojazdy (${pastLegs})`
                      }
                      title={showingPast ? 'ukryj minione dojazdy' : 'pokaż minione dojazdy'}
                      className={cx(
                        'flex h-11 min-w-11 items-center justify-center gap-0.5 rounded-inner hover:text-accent',
                        showingPast ? 'bg-active text-accent' : 'text-muted',
                      )}
                    >
                      <History className="size-4" aria-hidden="true" />
                      <span className="text-2xs font-bold tabular-nums">{pastLegs}</span>
                    </button>
                  )}
                  {/* Karty bez sprawdzonych godzin: czat sprawdza strony obiektów i zapisuje je
                      na kartach (do zatwierdzenia), a potem etykieta liczy się już sama. */}
                  <OpeningCheckButton date={day.date} cards={day.cards} />
                  {/* Są pomysły: czat dokłada je do dnia w wolne godziny (zmiany do zatwierdzenia). */}
                  {ideaCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        askChat(`ułóż dzień ${formatDayHeader(day.date)} (${day.date}) z pomysłów`)
                      }
                      aria-label={`ułóż ${formatShortDate(day.date)} z pomysłów`}
                      title="ułóż z pomysłów"
                      className="press flex size-11 items-center justify-center text-muted hover:text-accent"
                    >
                      <WandSparkles className="size-4" aria-hidden="true" />
                    </button>
                  )}
                  <TicketsButton start={day.date} compact />
                  <button
                    type="button"
                    onClick={() => add(day.date)}
                    aria-label={`dodaj kartę na ${formatShortDate(day.date)}`}
                    className="press flex size-11 items-center justify-center text-muted hover:text-accent"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <div className={cx('mx-3 h-0.5 rounded-full', isToday ? 'bg-accent' : 'bg-sel')} />
                {/* Nocny przejazd z poprzedniego dnia: tu tylko przyjazd, karta stoi w dniu odjazdu. */}
                {cards
                  .filter(
                    (c) =>
                      c.type === 'transport' &&
                      c.endTime &&
                      c.endDate === day.date &&
                      c.date &&
                      c.date < day.date &&
                      !c.deletedAt &&
                      !c.skipped &&
                      !c.variantOf,
                  )
                  .map((c) => (
                    <button
                      key={`arrival-${c.id}`}
                      type="button"
                      onClick={() => open(c.id)}
                      className="mx-3 flex min-h-11 items-center gap-2 text-left text-sm text-muted hover:text-accent"
                    >
                      <ArrowRightToLine className="size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        przyjazd <b className="text-text tabular-nums">{c.endTime}</b> ·{' '}
                        {c.title || placeLine(c) || 'transport'}
                      </span>
                    </button>
                  ))}
                {day.cards.length > 0 && (
                  <DayCards date={day.date} cards={day.cards} tile={tile} showPast={showingPast} />
                )}
              </section>
            )
          })}

        {groups.undated.length > 0 && (
          <section className="flex flex-col gap-1">
            <SectionLabel>pomysły</SectionLabel>
            {groups.undated.map((c) => tile(c))}
          </section>
        )}

        {groups.trash.length > 0 && (
          <section className="mt-4 flex flex-col gap-1">
            <button
              type="button"
              onClick={() => setShowTrash((v) => !v)}
              aria-expanded={showTrash}
              className="px-3 py-2 text-left text-xs text-subtle"
            >
              kosz · {groups.trash.length} {showTrash ? '' : '›'}
              <span className="block text-subtle">karty znikają po 30 dniach</span>
            </button>
            {showTrash &&
              groups.trash.map((c) => (
                <div key={c.id} className="island flex items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-subtle">
                    {c.title || 'bez tytułu'}
                  </span>
                  <button
                    type="button"
                    onClick={() => restoreCard(doc, c.id)}
                    className="min-h-11 px-2 text-xs text-accent"
                  >
                    przywróć
                  </button>
                </div>
              ))}
          </section>
        )}

        <AddButton
          onNew={() => add()}
          onPacking={openPacking}
          templates={templates}
          onImport={(files) =>
            void enqueueImport(trip.id, files).then(() => runImports(trip.id, doc))
          }
          onTemplate={(t) => open(createFromTemplate(doc, t), true)}
          onPaste={async () => {
            const id = await pasteAsCard(doc)
            if (id) open(id)
          }}
        />
        <ImportRunner />
        <ImportStatus />
        <DraftReview onEdit={(id) => open(id)} />
      </main>
      {openId && <CardSheet cardId={openId} isNew={isNew} onClose={close} />}
      {moving && (
        <MoveSheet
          card={moving}
          days={groups.days.map((d) => d.date)}
          onPick={(date) => {
            const id = moving.id
            if (date)
              withUndo(doc, `przeniesiono na ${formatShortDate(date)}`, () =>
                moveCardToDay(doc, id, date),
              )
            else withUndo(doc, 'karta w pomysłach', () => moveToIdeas(doc, id))
            setMoving(null)
          }}
          onClose={() => setMoving(null)}
        />
      )}
    </>
  )
}

/** Karty dnia na osi: między nimi dojazdy, ostrzeżenia, wyjście z noclegu i powrót. */
function DayCards({
  date,
  cards,
  tile,
  showPast,
}: {
  date: string
  cards: CardSnapshot[]
  tile: (c: CardSnapshot, stayUntil?: string, inDay?: boolean, sky?: Sky) => ReactNode
  /** Minione dojazdy odsłonięte ikoną w nagłówku dnia. */
  showPast: boolean
}) {
  const { trip } = useTrip()
  const { legs, plans, limited, early, refresh } = useDayPlans(date)
  const everything = useCards()
  const options = useMemo(() => variantsByMain(everything), [everything])
  const stays = stayTimes(cards, legs, plans, trip.travelBufferMin)
  // Deszcz i burza nad kartami dnia (animacja w tle kafelka); prognoza godzinowa, 7 dni naprzód.
  const skies = useDaySkies(date, everything)
  const now = useTripNow()
  const isPast = (leg: DayGap) => Boolean(now && legIsPast(leg, date, now, cards))
  // Linia „teraz” przed pierwszą kartą, której pora jeszcze nie minęła.
  const timed = cards.filter((c) => c.time)
  const upcoming = now && timed.find((c) => (c.time as string) > now.time)
  const lineBefore = now?.date === date && upcoming ? upcoming.id : undefined
  const lineAtEnd = now?.date === date && !upcoming && timed.length > 0
  const endLeg = legs.find((l) => l.kind === 'end')
  const row = (leg: DayGap | undefined) =>
    leg &&
    (showPast || !isPast(leg)) && (
      <div className="pl-[52px]">
        <LegRow
          leg={leg}
          date={date}
          plan={plans[leg.id]}
          bufferMin={trip.travelBufferMin}
          onRefresh={refresh}
          early={early.includes(leg.id)}
        />
      </div>
    )

  const cardRow = (c: CardSnapshot) => (
    <div
      className={cx(
        'flex gap-1 transition-opacity duration-500',
        now && cardIsPast(c, now, nextStart(c, cards)) && 'opacity-60',
      )}
    >
      {options.has(c.id) ? (
        <div className="min-w-0 flex-1">
          <VariantCarousel
            main={c}
            variants={options.get(c.id) ?? []}
            time={(card) => <TimeCell card={card} className="pt-3" />}
            tile={(card) => tile(card, stays.get(card.id), true, skies.get(card.id))}
          />
        </div>
      ) : (
        <>
          <TimeCell card={c} className="pt-3" />
          <div className="min-w-0 flex-1">{tile(c, stays.get(c.id), true, skies.get(c.id))}</div>
        </>
      )}
    </div>
  )
  // Przypięte stoją na górze dnia; ich dojazdy i linia „teraz” zostają w porządku godzin.
  const pinned = cards.filter((c) => c.pinned)

  return (
    <div className="flex flex-col gap-1">
      {pinned.length > 0 && (
        <div className="flex flex-col gap-1 border-b border-line pb-1">
          {pinned.map((c) => (
            <Fragment key={c.id}>{cardRow(c)}</Fragment>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1">
        {row(legs.find((l) => l.kind === 'start'))}
        {cards.map((c) => (
          <Fragment key={c.id}>
            {lineBefore === c.id && now && <NowLine time={now.time} />}
            {!c.pinned && cardRow(c)}
            {/* Powrót do noclegu jest jeszcze przed Wami, więc „teraz” stoi nad nim. */}
            {lineAtEnd && now && endLeg?.from === c.id && <NowLine time={now.time} />}
            {row(legs.find((l) => l.from === c.id))}
          </Fragment>
        ))}
        {lineAtEnd && now && !endLeg && <NowLine time={now.time} />}
      </div>
      <DayTravelSummary plans={plans} limited={limited} />
    </div>
  )
}

/** Filtr jak pozycja menu dolnego: sama ikona, po włączeniu wysuwa się nazwa. */
function FilterChip({
  label,
  on,
  onClick,
  children,
}: {
  label: string
  on: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={(e) => {
        onClick()
        // Nazwa wysuwa się 200 ms; bez tego przy końcu paska zostałaby poza krawędzią.
        const chip = e.currentTarget
        setTimeout(() => chip.scrollIntoView({ inline: 'nearest', block: 'nearest' }), 220)
      }}
      className={cx(
        'flex h-11 min-w-11 shrink-0 items-center justify-center rounded-inner transition-colors',
        on ? 'bg-active px-3 text-accent' : 'text-muted hover:text-text',
      )}
    >
      {children}
      <span
        className={cx(
          'overflow-hidden text-sm font-bold whitespace-nowrap transition-[max-width,margin] duration-200',
          on ? 'ml-2 max-w-32' : 'max-w-0',
        )}
      >
        {label}
      </span>
    </button>
  )
}

function NowLine({ time }: { time: string }) {
  return (
    <div
      className="flex items-center gap-2 text-2xs font-bold text-accent"
      aria-label={`teraz ${time}`}
    >
      <span className="h-0.5 flex-1 rounded-full bg-accent" />
      teraz {time}
    </div>
  )
}

/** Przytrzymanie karty: wybór dnia (godzina zostaje, nocleg zachowuje liczbę nocy) albo do pomysłów. */
function MoveSheet({
  card,
  days,
  onPick,
  onClose,
}: {
  card: CardSnapshot
  days: string[]
  onPick: (date: string | undefined) => void
  onClose: () => void
}) {
  useDismiss(true, onClose)
  const exit = useExit('sheet')
  return (
    <div
      ref={exit}
      role="dialog"
      aria-modal="true"
      aria-label="przenieś kartę"
      className="fade-in fixed inset-0 z-(--z-dialog) flex flex-col justify-end bg-bg/70"
    >
      {/* Zamyka nowe dotknięcie, nie „klik” z puszczenia palca po przytrzymaniu karty. */}
      <button
        type="button"
        aria-label="anuluj"
        onPointerDown={onClose}
        onKeyDown={(e) => e.key === 'Enter' && onClose()}
        className="min-h-12 flex-1"
      />
      <section className="island sheet-in mx-px mb-px flex max-h-[70dvh] flex-col overflow-hidden">
        <h2 className="truncate border-b border-line px-4 py-3 text-sm font-bold">
          przenieś: {card.title || 'bez tytułu'}
        </h2>
        <div className="flex flex-col overflow-y-auto p-1">
          {days.map((date) => (
            <button
              key={date}
              type="button"
              disabled={date === card.date}
              onClick={() => onPick(date)}
              className="flex min-h-11 items-center rounded-inner px-3 text-left text-sm hover:bg-raised disabled:text-accent"
            >
              {formatDayHeader(date)}
              {date === card.date && ' · obecny'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onPick(undefined)}
            className="flex min-h-11 items-center gap-2 rounded-inner border-t border-line px-3 text-left text-sm text-accent hover:bg-raised"
          >
            <Lightbulb className="size-4" aria-hidden="true" />
            do pomysłów
          </button>
        </div>
      </section>
    </div>
  )
}

/**
 * „sprawdź godziny” przy dniu: pyta czat o karty tego dnia bez godzin otwarcia (albo ze starymi),
 * najwyżej osiem — tyle bierze jedno wywołanie narzędzia. Każda karta to jedno wyszukiwanie w sieci,
 * dlatego dzień po dniu, a nie cały wyjazd naraz.
 */
function OpeningCheckButton({ date, cards }: { date: string; cards: CardSnapshot[] }) {
  const toCheck = cards
    .filter(
      (c) =>
        (c.type === 'sight' || c.type === 'food') &&
        !c.deletedAt &&
        !c.skipped &&
        !c.variantOf &&
        (!c.opening || openingStale(c.opening)),
    )
    .slice(0, 8)
  if (!toCheck.length) return null
  const names = toCheck.map((c) => c.location?.name || c.title || 'bez tytułu')
  return (
    <button
      type="button"
      onClick={() =>
        askChat(
          `sprawdź godziny otwarcia na ${formatDayHeader(date)} (${date}) dla: ${names.join(', ')}`,
        )
      }
      aria-label={`sprawdź godziny otwarcia ${formatShortDate(date)}`}
      title={`sprawdź godziny otwarcia (${toCheck.length} ${toCheck.length === 1 ? 'karta' : 'karty'}, tyle samo wyszukiwań)`}
      className="press flex size-11 items-center justify-center text-muted hover:text-accent"
    >
      <Clock3 className="size-4" aria-hidden="true" />
    </button>
  )
}
