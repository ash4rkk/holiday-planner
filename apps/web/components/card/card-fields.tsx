'use client'

import {
  addDays,
  arrivalLabel,
  arriveEarlyMin,
  CARD_STATUS_LABELS,
  type CardLocation,
  type CardSnapshot,
  dateRange,
  daysBetween,
  type EditableCardFields,
  formatShortDate,
  navigationUrl,
  offMapReason,
  placeUrl,
  todayLocal,
} from '@planer/core'
import {
  ArrowRightToLine,
  Bell,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Clock,
  Coins,
  Flag,
  Hourglass,
  type LucideIcon,
  MapPin,
  Navigation,
  Search,
  Sparkles,
  TimerReset,
  X,
} from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { AmountBadge } from '@/components/amounts'
import { MiniMap } from '@/components/map/mini-map'
import { cx, inputClass } from '@/components/ui'
import { findPlace, locateAddress, resolvePastedPlace } from '@/lib/place-card'
import { useDismiss } from '@/lib/use-dismiss'
import { useTrip } from '@/lib/yjs/trip-doc'
import { formatDuration, formatRemind, REMIND_OPTIONS } from './type-style'
import { DayWheel, TimeWheel, WHEEL_HEIGHT } from './wheel'

type Key =
  | 'date'
  | 'endDate'
  | 'time'
  | 'endTime'
  | 'durationMin'
  | 'location'
  | 'destination'
  | 'remindMin'
  | 'arriveEarlyMin'
type TimeKey = Exclude<Key, 'location' | 'destination'>

const WHEN: { key: TimeKey; label: string; value: (card: CardSnapshot) => string }[] = [
  { key: 'date', label: 'data', value: (c) => formatShortDate(c.date as string) },
  {
    key: 'endDate',
    label: 'data końcowa',
    value: (c) => `do ${formatShortDate(c.endDate as string)}`,
  },
  { key: 'time', label: 'godzina', value: (c) => c.time as string },
  { key: 'endTime', label: 'przyjazd', value: (c) => `przyjazd ${arrivalLabel(c)}` },
  {
    key: 'durationMin',
    label: 'czas trwania',
    value: (c) => formatDuration(c.durationMin as number),
  },
  { key: 'remindMin', label: 'przypomnienie', value: (c) => formatRemind(c.remindMin as number) },
  {
    key: 'arriveEarlyMin',
    label: 'na miejscu wcześniej',
    value: (c) =>
      c.arriveEarlyMin ? `na miejscu ${formatDuration(c.arriveEarlyMin)} wcześniej` : 'na styk',
  },
]

const EARLY_OPTIONS = [0, 10, 15, 30, 45, 60, 90, 120, 150, 180] as const

/** Zapas przed kartą ma sens przy transporcie (odprawa, peron); przy innych kartach go nie pokazujemy. */
const whenFields = (card: CardSnapshot) =>
  WHEN.filter(
    (f) =>
      (f.key !== 'arriveEarlyMin' || card.type === 'transport') &&
      // Transport: przyjazd zamiast czasu trwania (czas zostaje, gdy już był ustawiony).
      (f.key !== 'endTime' || card.type === 'transport') &&
      (f.key !== 'durationMin' || card.type !== 'transport' || card.durationMin !== undefined) &&
      // Kilka dni trwa nocleg albo wynajem auta; przy innych kartach tylko, gdy już ustawiona.
      (f.key !== 'endDate' ||
        card.type === 'stay' ||
        card.type === 'transport' ||
        card.endDate !== undefined),
  )

/** Wysepka karty z małą etykietą. */
export function Section({
  label,
  action,
  children,
}: {
  label: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="island flex flex-col gap-1 p-2">
      <div className="flex min-h-6 items-center gap-2">
        <h3 className="flex-1 text-xs text-subtle">{label}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

const WEEKDAY = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb']
const weekday = (date: string) => WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()] as string

const pill = 'flex min-h-10 items-center gap-2 rounded-full border text-sm transition-colors'
const tile =
  'flex min-h-20 flex-col items-center justify-center gap-1 rounded-island border p-2 text-center transition-colors'

const WHEN_ICON: Record<TimeKey, LucideIcon> = {
  date: CalendarDays,
  endDate: CalendarRange,
  time: Clock,
  endTime: ArrowRightToLine,
  durationMin: Hourglass,
  remindMin: Bell,
  arriveEarlyMin: TimerReset,
}

/** Pola ustawiane bębenkami przy kaflach „kiedy” i „godzina” — bez pigułek. */
const IN_WHEELS: TimeKey[] = ['date', 'time', 'durationMin']

/** „dzień 3” dla daty w wyjeździe (bez dat wyjazdu albo poza nim — nic). */
function tripDay(start: string | null, date: string): string | undefined {
  if (!start) return undefined
  const n = daysBetween(start, date) + 1
  return n >= 1 ? `dzień ${n}` : undefined
}

/** Godzina po `min` minutach (HH:MM, po północy od nowa). */
function clockAfter(time: string, min: number): string {
  const [h = 0, m = 0] = time.split(':').map(Number)
  const total = (h * 60 + m + min) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/**
 * Podgląd karty: kiedy, godzina z czasem trwania, koszt i rezerwacja w jednym wierszu pod mapą,
 * tylko do czytania (zmiany w edycji, ołówkiem w pasku).
 */
export function FactsLine({ card, onMap = false }: { card: CardSnapshot; onMap?: boolean }) {
  const arrival = arrivalLabel(card)
  const when =
    card.variantOf !== undefined
      ? 'wariant'
      : card.date
        ? `${weekday(card.date)} ${formatShortDate(card.date)}`
        : 'pomysł'
  // Godziny od–do zamiast czasu trwania: krócej, więc wiersz mieści się w jednej linii.
  const time = card.time
    ? `${card.time}${arrival ? ` → ${arrival}` : card.durationMin ? `–${clockAfter(card.time, card.durationMin)}` : ''}`
    : undefined
  const by = card.status !== 'booked' && card.booking?.required ? card.booking.by : undefined
  const tone =
    card.status === 'missing' ? 'text-amber' : card.status === 'booked' ? 'text-green' : ''
  const parts: ReactNode[] = [
    <span key="when" className="flex items-center gap-1 whitespace-nowrap">
      <CalendarDays className="size-4 text-subtle" aria-hidden="true" />
      {when}
    </span>,
    time && (
      <span key="time" className="flex items-center gap-1 whitespace-nowrap tabular-nums">
        <Clock className="size-4 text-subtle" aria-hidden="true" />
        {time}
      </span>
    ),
    card.amounts.length > 0 && (
      <AmountBadge key="cost" amounts={card.amounts} date={card.date} plain />
    ),
    card.status && (
      <span key="status" className={cx('font-bold whitespace-nowrap', tone)}>
        {CARD_STATUS_LABELS[card.status]}
        {by && ` do ${formatShortDate(by)}`}
      </span>
    ),
  ].filter(Boolean)
  return (
    <p
      className={cx(
        // Bez kropek między częściami: przy zawinięciu nie zostają na końcu linii.
        'flex flex-wrap items-center gap-x-3 gap-y-1 text-sm',
        // Na mapie przy lewej krawędzi, na winiecie; bez mapy wcięty jak wysepki.
        onMap ? 'px-1 font-bold' : 'px-2',
      )}
    >
      {parts}
    </p>
  )
}

/** Kafel faktu karty: mała etykieta, wartość, dopisek; dotknięcie rozwija edycję pod siatką. */
function FactTile({
  icon: Icon,
  label,
  value,
  detail,
  pressed,
  empty,
  onClick,
}: {
  icon: LucideIcon
  label: string
  value: string
  detail?: string
  pressed?: boolean
  empty?: boolean
  onClick?: () => void
}) {
  const body = (
    <>
      <span className="flex items-center gap-1 text-2xs text-subtle">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </span>
      <b className={cx('tabular-nums', empty && 'font-normal text-muted')}>{value}</b>
      {detail && <span className="text-xs text-muted">{detail}</span>}
    </>
  )
  const base =
    'flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-island border px-3 py-2 text-left transition-colors'
  if (!onClick) return <div className={cx(base, 'border-line bg-panel')}>{body}</div>
  return (
    <button
      type="button"
      aria-expanded={pressed}
      onClick={onClick}
      className={cx(
        'press',
        base,
        pressed
          ? 'border-accent bg-active'
          : empty
            ? 'border-dashed border-line'
            : 'border-line bg-panel',
      )}
    >
      {body}
    </button>
  )
}

/**
 * Pola karty: „kiedy” jako kafelki dni wyjazdu (plus „pomysł” i „inna data”) i pigułki godziny,
 * czasu i przypomnienia (dotknięcie otwiera pole pod spodem), potem miejsca i dalsze wysepki z
 * `children`, a na dole kafelki dodatków: miejsce, rezerwacja i `addons`.
 */
export function CardSections({
  card,
  onChange,
  editable = true,
  children,
  addons,
}: {
  card: CardSnapshot
  onChange: (patch: Partial<EditableCardFields>) => void
  /** Podgląd karty: bez pól miejsca, pustych pigułek i kafelków dodatków (kafle z bębenkami zostają). */
  editable?: boolean
  children?: ReactNode
  addons?: ReactNode
}) {
  const { trip } = useTrip()
  const [editing, setEditing] = useState<TimeKey | null>(null)
  // Kafel „kiedy” rozwija dni, kafel godziny — pigułki godziny, czasu i przypomnienia.
  const [openTile, setOpenTile] = useState<'day' | 'time' | null>(null)
  const toggleTile = (t: 'day' | 'time') => setOpenTile((v) => (v === t ? null : t))
  const [opened, setOpened] = useState<Set<Key>>(new Set())
  const open = (key: Key) => setOpened((s) => new Set(s).add(key))
  // Karta, która powinna mieć pinezkę, a jej nie ma, od razu pokazuje pole miejsca.
  const shown = (key: Key) =>
    card[key] !== undefined || opened.has(key) || (key === 'location' && !!offMapReason(card))
  const clear = (key: Key) => {
    setEditing(null)
    setOpened((s) => {
      const next = new Set(s)
      next.delete(key)
      return next
    })
    onChange({ [key]: undefined })
  }
  const active = whenFields(card).find((f) => f.key === editing)
  // „Dokąd” ma sens tylko przy transporcie: bez tego nie wiadomo, skąd liczyć następny dojazd.
  const places = [
    { key: 'location' as const, label: 'miejsce', icon: MapPin },
    ...(card.type === 'transport'
      ? [{ key: 'destination' as const, label: 'dokąd', icon: Flag }]
      : []),
  ]
  // Wariant nie ma własnej daty (liczy się karta główna), więc nie ma też wyboru dnia.
  const variant = card.variantOf !== undefined
  const days = trip.startDate && trip.endDate ? dateRange(trip.startDate, trip.endDate) : []
  const pills = whenFields(card).filter((f) => f.key !== 'date' || !days.length)
  // Bębenek: dni wyjazdu i po dwa dni przed i po (lot dzień wcześniej, powrót nocą); data karty spoza
  // tego zakresu też, żeby nie zniknęła. Pomysł to „do pomysłów” w dolnym pasku arkusza.
  const wheelDays =
    trip.startDate && trip.endDate
      ? [
          ...new Set([
            ...dateRange(addDays(trip.startDate, -2), addDays(trip.endDate, 2)),
            ...(card.date ? [card.date] : []),
          ]),
        ].sort()
      : []
  const dayBox = useRef<HTMLDivElement>(null)
  const timeBox = useRef<HTMLDivElement>(null)
  const [wheelUp, setWheelUp] = useState(false)
  // Pod kafelkiem musi zmieścić się dymek nad pływającym paskiem arkusza (ok. 96 px), inaczej w górę.
  const placeWheel = (box: HTMLDivElement | null) => {
    const scroller = box?.closest('.overflow-y-auto')
    if (!box || !scroller) return
    const below = scroller.getBoundingClientRect().bottom - 96 - box.getBoundingClientRect().bottom
    setWheelUp(below < WHEEL_HEIGHT)
  }
  // Dymki z bębenkami zamyka Esc i dotknięcie poza kafelkiem i dymkiem.
  useDismiss(openTile === 'day' && days.length > 0, () => setOpenTile(null), dayBox)
  useDismiss(openTile === 'time', () => setOpenTile(null), timeBox)

  return (
    <div className="flex flex-col gap-2">
      {/* Podgląd: zamiast kafli jeden wiersz pod mapą (FactsLine). */}
      {editable && (
        <section className="flex flex-col gap-2" aria-label="kiedy">
          <div className="grid grid-cols-2 gap-1">
            <div ref={dayBox} className="relative grid">
              <FactTile
                icon={CalendarDays}
                label="kiedy"
                pressed={openTile === 'day'}
                onClick={
                  variant
                    ? undefined
                    : () => {
                        // Bez dat wyjazdu nie ma kafelków dni: od razu pole daty.
                        if (!days.length) setEditing(openTile === 'day' ? null : 'date')
                        else placeWheel(dayBox.current)
                        toggleTile('day')
                      }
                }
                value={
                  variant
                    ? 'wariant'
                    : card.date
                      ? `${weekday(card.date)} ${formatShortDate(card.date)}`
                      : 'pomysł'
                }
                detail={
                  variant
                    ? 'dzień z karty głównej'
                    : card.date
                      ? [
                          tripDay(trip.startDate, card.date),
                          card.endDate && `do ${formatShortDate(card.endDate)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || undefined
                      : 'bez dnia'
                }
              />
              {!variant && openTile === 'day' && days.length > 0 && (
                <DayWheel
                  days={wheelDays}
                  value={card.date}
                  start={trip.startDate}
                  end={trip.endDate}
                  up={wheelUp}
                  onPick={(date) => {
                    setEditing(null)
                    onChange({ date })
                  }}
                />
              )}
            </div>
            <div ref={timeBox} className="relative grid">
              <FactTile
                icon={Clock}
                label="godzina"
                pressed={openTile === 'time'}
                empty={!card.time}
                onClick={() => {
                  placeWheel(timeBox.current)
                  toggleTile('time')
                }}
                value={
                  card.time
                    ? arrivalLabel(card)
                      ? `${card.time} → ${arrivalLabel(card)}`
                      : card.time
                    : 'dodaj godzinę'
                }
                detail={card.durationMin ? formatDuration(card.durationMin) : undefined}
              />
              {openTile === 'time' && (
                <TimeWheel
                  time={card.time}
                  durationMin={card.durationMin}
                  showDuration={whenFields(card).some((f) => f.key === 'durationMin')}
                  up={wheelUp}
                  onTime={(time) => onChange({ time })}
                  onDuration={(durationMin) => onChange({ durationMin })}
                />
              )}
            </div>
            {card.amounts.length > 0 && (
              <div className="island flex min-h-16 flex-col justify-center gap-1 px-3 py-2">
                <span className="flex items-center gap-1 text-2xs text-subtle">
                  <Coins className="size-3.5" aria-hidden="true" />
                  koszt
                </span>
                <AmountBadge amounts={card.amounts} date={card.date} className="self-start" />
              </div>
            )}
            <StatusTile card={card} onChange={onChange} wide={card.amounts.length === 0} />
          </div>
          <div className="flex flex-wrap gap-1 empty:hidden">
            {pills
              .filter((f) => !variant || f.key !== 'date')
              // Dzień, godzinę i czas trwania ustawiają bębenki; reszta (przyjazd, przypomnienie…) to pigułki.
              .filter((f) => !IN_WHEELS.includes(f.key))
              .map(({ key, label, value }) => {
                const Icon = WHEN_ICON[key]
                const set = card[key] !== undefined
                return set ? (
                  <span
                    key={key}
                    className={cx(
                      pill,
                      'pr-1 pl-3',
                      editing === key ? 'border-accent bg-active' : 'border-line bg-panel',
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={editing === key}
                      onClick={() => setEditing(editing === key ? null : key)}
                      className="flex min-h-10 items-center gap-2"
                    >
                      <Icon className="size-4 text-muted" aria-hidden="true" />
                      <b className="tabular-nums">{value(card)}</b>
                    </button>
                    <button
                      type="button"
                      onClick={() => clear(key)}
                      aria-label={`usuń: ${label}`}
                      className="press hit flex size-8 items-center justify-center rounded-full text-subtle hover:bg-raised hover:text-red"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ) : !editable ? null : (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={editing === key}
                    onClick={() => setEditing(editing === key ? null : key)}
                    className={cx(
                      pill,
                      'px-3',
                      editing === key
                        ? 'border-accent bg-active text-accent'
                        : 'border-dashed border-line text-muted hover:text-accent',
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {label}
                  </button>
                )
              })}
          </div>
          {active && (
            <div className="island fade-in p-2">
              <Row label={active.label} onClear={() => clear(active.key)}>
                <FieldInput field={active.key} card={card} onChange={onChange} />
              </Row>
            </div>
          )}
        </section>
      )}

      {places
        .filter((p) => editable && shown(p.key))
        .map(({ key, label }) => (
          <Section
            key={key}
            label={label}
            action={
              <button
                type="button"
                onClick={() => clear(key)}
                aria-label={`usuń pole ${label}`}
                className="press -my-2.5 -mr-1.5 flex size-11 items-center justify-center text-subtle hover:text-red"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            }
          >
            <LocationField
              field={key}
              card={card}
              onChange={onChange}
              // Mapa i nawigacja miejsca karty stoją w nagłówku (PlaceHeader).
              bare={key === 'location'}
            />
          </Section>
        ))}

      {children}

      {editable && (
        <div className="grid grid-cols-4 gap-1">
          {places
            .filter((p) => !shown(p.key))
            .map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => open(key)}
                className={cx(tile, 'border-dashed border-line text-muted hover:text-accent')}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="text-2xs">{label}</span>
              </button>
            ))}
          {addons}
        </div>
      )}
    </div>
  )
}

/**
 * Rezerwacja jednym kafelkiem w siatce faktów: brak → „do rezerwacji” (bursztyn) → „zarezerwowane”
 * (zieleń) → brak. Dopisek: termin z `booking`, gdy jeszcze nie zarezerwowane.
 */
function StatusTile({
  card,
  onChange,
  wide,
}: {
  card: CardSnapshot
  onChange: (patch: Partial<EditableCardFields>) => void
  /** Bez kafla kosztu zajmuje cały wiersz. */
  wide?: boolean
}) {
  const next =
    card.status === undefined ? 'missing' : card.status === 'missing' ? 'booked' : undefined
  const tone =
    card.status === 'missing' ? 'text-amber' : card.status === 'booked' ? 'text-green' : ''
  const by = card.status !== 'booked' && card.booking?.required ? card.booking.by : undefined
  const late = by !== undefined && by < todayLocal()
  return (
    <button
      type="button"
      onClick={() => onChange({ status: next })}
      aria-label={`rezerwacja: ${card.status ? CARD_STATUS_LABELS[card.status] : 'brak'}, zmień`}
      className={cx(
        'press flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-island border px-3 py-2 text-left transition-colors',
        wide && 'col-span-2',
        card.status ? 'border-line bg-panel' : 'border-dashed border-line',
      )}
    >
      <span className="flex items-center gap-1 text-2xs text-subtle">
        <CalendarCheck className={cx('size-3.5', tone)} aria-hidden="true" />
        rezerwacja
      </span>
      <b className={cx(card.status ? tone : 'font-normal text-muted')}>
        {card.status ? CARD_STATUS_LABELS[card.status] : 'bez rezerwacji'}
      </b>
      {by && (
        <span className={cx('text-xs', late ? 'text-red' : 'text-muted')}>
          {late ? `termin minął ${formatShortDate(by)}` : `do ${formatShortDate(by)}`}
        </span>
      )}
    </button>
  )
}

function Row({
  label,
  onClear,
  children,
}: {
  label: string
  onClear?: () => void
  children: ReactNode
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-xs text-subtle">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={`usuń pole ${label}`}
          className="press flex size-11 shrink-0 items-center justify-center text-subtle hover:text-red"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function FieldInput({
  field,
  card,
  onChange,
}: {
  field: Key
  card: CardSnapshot
  onChange: (patch: Partial<EditableCardFields>) => void
}) {
  switch (field) {
    case 'date':
      return (
        <input
          type="date"
          className={inputClass}
          value={card.date ?? ''}
          onChange={(e) => onChange({ date: e.target.value || undefined })}
        />
      )
    case 'endDate':
      return (
        <input
          type="date"
          className={inputClass}
          min={card.date}
          value={card.endDate ?? ''}
          onChange={(e) => onChange({ endDate: e.target.value || undefined })}
        />
      )
    case 'time':
      return (
        <input
          type="time"
          className={inputClass}
          value={card.time ?? ''}
          onChange={(e) => onChange({ time: e.target.value || undefined })}
        />
      )
    case 'endTime':
      return (
        <div className="flex flex-col gap-1">
          <input
            type="time"
            className={inputClass}
            value={card.endTime ?? ''}
            onChange={(e) => onChange({ endTime: e.target.value || undefined })}
          />
          {card.date && (
            <button
              type="button"
              aria-pressed={card.endDate === addDays(card.date, 1)}
              onClick={() =>
                onChange({
                  endDate:
                    card.endDate === addDays(card.date as string, 1)
                      ? undefined
                      : addDays(card.date as string, 1),
                })
              }
              className={cx(
                'press min-h-11 self-start rounded-full border px-3 text-sm',
                card.endDate === addDays(card.date, 1)
                  ? 'border-accent bg-active text-accent'
                  : 'border-line text-muted',
              )}
            >
              następnego dnia
            </button>
          )}
        </div>
      )
    case 'durationMin':
      return (
        <select
          className={inputClass}
          value={card.durationMin ?? ''}
          onChange={(e) =>
            onChange({ durationMin: e.target.value ? Number(e.target.value) : undefined })
          }
        >
          <option value="">—</option>
          {[15, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720].map((m) => (
            <option key={m} value={m}>
              {formatDuration(m)}
            </option>
          ))}
        </select>
      )
    case 'remindMin':
      return (
        <select
          className={inputClass}
          value={card.remindMin ?? ''}
          onChange={(e) =>
            onChange({ remindMin: e.target.value ? Number(e.target.value) : undefined })
          }
        >
          <option value="">—</option>
          {REMIND_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {formatRemind(m)}
            </option>
          ))}
        </select>
      )
    case 'arriveEarlyMin':
      return (
        <select
          className={inputClass}
          value={card.arriveEarlyMin ?? ''}
          onChange={(e) =>
            onChange({ arriveEarlyMin: e.target.value ? Number(e.target.value) : undefined })
          }
        >
          <option value="">
            domyślnie {formatDuration(arriveEarlyMin({ ...card, arriveEarlyMin: undefined }))}
          </option>
          {EARLY_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m ? formatDuration(m) : 'na styk'}
            </option>
          ))}
        </select>
      )
    case 'location':
    case 'destination':
      return <LocationField field={field} card={card} onChange={onChange} />
  }
}

/** Krótki opis pól do kafelka na Liście: '14:30 · 2 h · do 16 lip'. */
export function fieldsSummary(card: CardSnapshot): string {
  // Transport z przyjazdem: '08:54 → 19:49'; na osi dnia godziny stoją w kolumnie obok.
  const arrival = arrivalLabel(card)
  return [
    card.time && (arrival ? `${card.time} → ${arrival}` : card.time),
    !arrival && card.durationMin && formatDuration(card.durationMin),
    !card.endTime && card.endDate && `do ${formatShortDate(card.endDate)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Miejsce: nazwa i adres ręcznie albo wklejony link z Map Google, mapka i nawigacja. Bez pinezki:
 * adres szuka geokoder po wyjściu z pola, nazwę przetłumaczoną przez Mapy Google — „znajdź przez
 * AI”, a „szukaj w Mapach Google” pomaga zdobyć link, gdy oba zawiodą.
 */
function LocationField({
  field,
  card,
  onChange,
  bare = false,
}: {
  field: 'location' | 'destination'
  card: CardSnapshot
  onChange: (patch: Partial<EditableCardFields>) => void
  /** Bez mapki i przycisków nawigacji, gdy pokazuje je nagłówek karty. */
  bare?: boolean
}) {
  const { trip } = useTrip()
  const location = card[field]
  const [link, setLink] = useState('')
  const [state, setState] = useState<'idle' | 'resolving' | 'failed' | 'offline'>('idle')
  const [lookup, setLookup] = useState<'idle' | 'searching' | 'notFound' | 'offline'>('idle')
  const [finding, setFinding] = useState<
    'idle' | 'asking' | 'notFound' | 'localUnavailable' | 'offline'
  >('idle')
  // Co znalazło Google albo AI — do sprawdzenia na mapce pod spodem.
  const [found, setFound] = useState<{ label: string; source: 'google' | 'ai' } | null>(null)
  const [relink, setRelink] = useState(false)
  const hasCoords = location?.lat !== undefined && location?.lng !== undefined

  const set = (patch: Partial<CardLocation>) =>
    onChange({ [field]: { name: location?.name ?? '', ...location, ...patch } })

  // Adres bez pinezki: współrzędne z geokodera (bez AI), żeby miejsce było na Mapie.
  const locate = async () => {
    const address = location?.address?.trim()
    if (!address || !location || hasCoords) return
    setLookup('searching')
    let at: Awaited<ReturnType<typeof locateAddress>>
    try {
      at = await locateAddress(location.name, address)
    } catch {
      setLookup('offline')
      return
    }
    setLookup(at ? 'idle' : 'notFound')
    if (at) onChange({ [field]: { ...location, ...at } })
  }

  // Miejsce bez pinezki (np. nazwa przetłumaczona przez Mapy Google): Google Places, potem AI.
  // Współrzędne dochodzą do miejsca — nazwa i link zostają, adres z Google tylko gdy go nie było.
  const find = async () => {
    const name = location?.name?.trim()
    if (!name || !location) return
    setFinding('asking')
    let place: Awaited<ReturnType<typeof findPlace>>
    try {
      place = await findPlace(trip.id, {
        name,
        ...(location.address && { address: location.address }),
      })
    } catch {
      setFinding('offline')
      return
    }
    if (!place) {
      setFinding('notFound')
      return
    }
    if ('skipped' in place) {
      setFinding('localUnavailable')
      return
    }
    setFinding('idle')
    setFound({ label: place.label, source: place.source })
    onChange({
      [field]: {
        ...location,
        lat: place.lat,
        lng: place.lng,
        ...(!location.address && place.address && { address: place.address }),
      },
    })
  }

  const resolve = async (text: string) => {
    if (!text.trim()) return
    setState('resolving')
    let place: Awaited<ReturnType<typeof resolvePastedPlace>>
    try {
      place = await resolvePastedPlace(text, trip.id)
    } catch {
      setState('offline')
      return
    }
    if (!place) {
      setState('failed')
      return
    }
    setLink('')
    setState('idle')
    setFound(null)
    setRelink(false)
    onChange({
      [field]: {
        // Nowy link przy zmianie miejsca: nazwa i adres z linku, nie stare.
        name: (!relink && location?.name) || place.name,
        address: (!relink && location?.address) || place.address || undefined,
        ...(place.lat != null && place.lng != null && { lat: place.lat, lng: place.lng }),
        ...(place.mapsUrl && { mapsUrl: place.mapsUrl }),
      },
    })
  }

  // Mapy Google: nazwa z adresem, a bez adresu z nazwą wyjazdu (zwykle miasto).
  const googleQuery = [
    location?.name?.trim(),
    location?.address?.trim() || trip.title.replace(/\(.*?\)/g, '').trim(),
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <div className="flex flex-col gap-1">
      <input
        className={inputClass}
        placeholder="nazwa miejsca"
        value={location?.name ?? ''}
        onChange={(e) => set({ name: e.target.value })}
      />
      <input
        className={inputClass}
        placeholder="adres (opcjonalnie)"
        value={location?.address ?? ''}
        onChange={(e) => {
          // Współrzędne z geokodera należą do starego adresu; z linku zostają.
          const { lat, lng, ...rest } = location ?? { name: '' }
          const keep = location?.mapsUrl && lat !== undefined ? { lat, lng } : {}
          onChange({ [field]: { ...rest, ...keep, address: e.target.value || undefined } })
          setLookup('idle')
          setFound(null)
        }}
        onBlur={() => void locate()}
      />
      {lookup === 'searching' && <span className="text-xs text-subtle">szukam adresu…</span>}
      {lookup === 'notFound' && (
        <span className="text-xs text-subtle">nie znaleziono adresu na mapie</span>
      )}
      {lookup === 'offline' && (
        <span className="text-xs text-red">● brak zasięgu — adres poszukam później</span>
      )}
      {!hasCoords && location?.name?.trim() && (
        <div className="flex flex-wrap items-center gap-x-2">
          <button
            type="button"
            disabled={finding === 'asking'}
            onClick={() => void find()}
            className="flex min-h-11 items-center gap-1 px-1 text-xs text-subtle hover:text-accent disabled:text-subtle"
          >
            <Search className="size-3.5" aria-hidden="true" />
            {finding === 'asking' ? 'szukam miejsca…' : 'znajdź na mapie ›'}
          </button>
          {finding === 'notFound' && (
            <span className="text-xs text-red">● nie znaleziono miejsca — wklej link</span>
          )}
          {finding === 'localUnavailable' && (
            <span className="text-xs text-subtle">
              nie znaleziono · lokalny Claude niepołączony — wklej link
            </span>
          )}
          {finding === 'offline' && (
            <span className="text-xs text-red">● brak zasięgu — spróbuj później</span>
          )}
        </div>
      )}
      {(!location?.mapsUrl || relink) && (
        <input
          className={inputClass}
          inputMode="url"
          placeholder="wklej link z Map Google"
          value={link}
          onChange={(e) => {
            setLink(e.target.value)
            setState('idle')
          }}
          onPaste={(e) => void resolve(e.clipboardData.getData('text'))}
          onBlur={() => void resolve(link)}
        />
      )}
      {!hasCoords && googleQuery && (
        <a
          href={placeUrl({ name: googleQuery })}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 flex-col justify-center self-start px-1 text-xs text-subtle hover:text-accent"
        >
          <span>szukaj w Mapach Google ›</span>
          <span className="text-2xs">skopiuj tam link miejsca i wklej go wyżej</span>
        </a>
      )}
      {state === 'resolving' && <span className="text-xs text-subtle">szukam miejsca…</span>}
      {state === 'failed' && (
        <span className="text-xs text-red">● nie rozpoznano linku do Map Google</span>
      )}
      {state === 'offline' && (
        <span className="text-xs text-red">● brak zasięgu — wklej link jeszcze raz później</span>
      )}
      {hasCoords && found && (
        <span className="flex min-w-0 items-center gap-1 text-xs text-subtle">
          {found.source === 'ai' ? (
            <>
              <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
              AI:
            </>
          ) : (
            // Atrybucja wyników Google, jak przy trasach.
            <span className="font-sans text-attrib not-italic">Google Maps</span>
          )}
          <span className="truncate">{found.label}</span>
          <span className="shrink-0">· sprawdź na mapce</span>
        </span>
      )}
      {hasCoords && !bare && (
        <MiniMap lat={location.lat as number} lng={location.lng as number} className="mt-1" />
      )}
      {(hasCoords || location?.mapsUrl) && !(bare && hasCoords) && (
        <div className="grid grid-cols-2 gap-1">
          {hasCoords && (
            <a
              href={navigationUrl({ lat: location.lat as number, lng: location.lng as number })}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 items-center justify-center gap-1 rounded-small bg-accent text-sm font-bold text-on-accent"
            >
              <Navigation className="size-4" aria-hidden="true" /> nawiguj
            </a>
          )}
          <a
            href={placeUrl(location ?? {})}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-11 items-center justify-center rounded-small border border-line text-sm text-muted"
          >
            Mapy Google ›
          </a>
        </div>
      )}
      {(hasCoords || location?.mapsUrl) && !relink && (
        <button
          type="button"
          onClick={() => setRelink(true)}
          className="min-h-11 self-start px-1 text-xs text-subtle hover:text-accent"
        >
          inne miejsce · wklej nowy link ›
        </button>
      )}
    </div>
  )
}
