'use client'

import { daysBetween, formatShortDate } from '@planer/core'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cx } from '@/components/ui'
import { formatDuration } from './type-style'

const ROW = 40
/** Widoczne wiersze bębenka: środkowy to wybrana wartość. */
const VISIBLE = 3
const PAD = ((VISIBLE - 1) / 2) * ROW
/** Wysokość dymku — do wyboru, czy otworzyć go nad kafelkiem. */
export const WHEEL_HEIGHT = ROW * VISIBLE + 8

type Item = { key: string; label: string; hint?: string }

/**
 * Bębenek: kręcenie palcem, wartość na środku zapisuje się po zatrzymaniu (`onPick`), dotknięcie
 * wiersza dokręca do niego. Ustawienie na starcie niczego nie zapisuje — dopiero ruch osoby.
 */
function Wheel({
  items,
  value,
  fallback,
  onPick,
  label,
  className,
  align = 'center',
}: {
  items: Item[]
  value: string | undefined
  /** Gdzie stanąć, gdy wartości nie ma (np. godzina 10 przy karcie bez godziny). */
  fallback?: string
  onPick: (key: string) => void
  label: string
  className?: string
  align?: 'center' | 'between'
}) {
  const list = useRef<HTMLDivElement>(null)
  const at = (key: string | undefined) =>
    key === undefined ? -1 : items.findIndex((i) => i.key === key)
  const initial = Math.max(0, at(value) >= 0 ? at(value) : at(fallback))
  const [center, setCenter] = useState(initial)
  const touched = useRef(false)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    if (list.current) list.current.scrollTop = initial * ROW
    // Tylko przy otwarciu: później bębenek prowadzi palec.
  }, [])
  useEffect(() => () => clearTimeout(settle.current), [])

  const onScroll = () => {
    const el = list.current
    if (!el) return
    const i = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)))
    if (i !== center) {
      setCenter(i)
      if (touched.current) navigator.vibrate?.(5)
    }
    // scrollend nie wszędzie jest; zapis po chwili bez ruchu.
    clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      const key = items[i]?.key
      if (touched.current && key !== undefined && key !== value) onPick(key)
    }, 140)
  }
  const touch = () => {
    touched.current = true
  }

  return (
    <div className={cx('relative', className)}>
      {/* Pas wybranej wartości na środku bębenka. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 rounded-inner bg-active"
        style={{ top: PAD, height: ROW }}
      />
      <div
        ref={list}
        role="listbox"
        aria-label={label}
        onScroll={onScroll}
        onPointerDown={touch}
        onWheel={touch}
        onKeyDown={touch}
        className="relative snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none]"
        style={{ height: ROW * VISIBLE, paddingBlock: PAD }}
      >
        {items.map((item, i) => {
          const off = Math.abs(i - center)
          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={i === center}
              onClick={() => {
                touched.current = true
                list.current?.scrollTo({ top: i * ROW, behavior: 'smooth' })
              }}
              className={cx(
                'flex w-full snap-center items-center gap-2 px-2 tabular-nums whitespace-nowrap transition-opacity',
                align === 'between' ? 'justify-between px-3' : 'justify-center',
                off === 0 ? 'font-bold' : off === 1 ? 'text-muted' : 'text-subtle opacity-60',
              )}
              style={{ height: ROW }}
            >
              <span>{item.label}</span>
              {item.hint && <span className="text-xs font-normal text-subtle">{item.hint}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Dymek z bębenkami pod kafelkiem albo nad nim, gdy pod spodem nie starcza miejsca. */
function WheelPopover({
  up,
  align = 'left',
  children,
}: {
  up: boolean
  align?: 'left' | 'right'
  children: ReactNode
}) {
  return (
    <div
      className={cx(
        'island pop-in absolute z-10 flex gap-1 p-1 shadow-float',
        align === 'left' ? 'left-0' : 'right-0',
        up ? 'bottom-full mb-1' : 'top-full mt-1',
      )}
    >
      {children}
    </div>
  )
}

const WEEKDAY = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb']
const weekday = (date: string) => WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()] as string

/** Bębenek dni pod kafelkiem „kiedy”; „1d” = pierwszy dzień wyjazdu, dni obok wyjazdu bez numeru. */
export function DayWheel({
  days,
  value,
  start,
  end,
  onPick,
  up = false,
}: {
  days: string[]
  /** Dzień karty; pomysł — bębenek stoi na pierwszym dniu wyjazdu i nic nie zapisuje bez ruchu. */
  value: string | undefined
  start: string | null
  end: string | null
  onPick: (date: string) => void
  up?: boolean
}) {
  const items = days.map((d) => ({
    key: d,
    label: `${weekday(d)} ${formatShortDate(d)}`,
    hint: start && end && d >= start && d <= end ? `${daysBetween(start, d) + 1}d` : undefined,
  }))
  return (
    <WheelPopover up={up}>
      <Wheel
        items={items}
        value={value}
        fallback={start ?? undefined}
        onPick={onPick}
        label="dzień"
        className="w-38"
        align="between"
      />
    </WheelPopover>
  )
}

const pad = (n: number) => String(n).padStart(2, '0')
const NONE = '-'
const HOURS: Item[] = [
  { key: NONE, label: '—' },
  ...Array.from({ length: 24 }, (_, h) => ({ key: pad(h), label: pad(h) })),
]
const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600, 720]

/**
 * Bębenki godziny, minut (co 5) i czasu trwania pod kafelkiem „godzina”. „—” na górze godzin
 * zdejmuje godzinę, na górze czasu — czas trwania. Nietypowe wartości karty (np. 10:07, 25 min)
 * stają w bębenku na swoim miejscu, żeby nic się nie zgubiło.
 */
export function TimeWheel({
  time,
  durationMin,
  showDuration,
  onTime,
  onDuration,
  up = false,
}: {
  time: string | undefined
  durationMin: number | undefined
  showDuration: boolean
  onTime: (time: string | undefined) => void
  onDuration: (min: number | undefined) => void
  up?: boolean
}) {
  const [h, setH] = useState(time?.slice(0, 2))
  const [m, setM] = useState(time?.slice(3, 5) ?? '00')
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => pad(i * 5)), m])].sort()
  const durations = [...new Set([...DURATIONS, ...(durationMin ? [durationMin] : [])])].sort(
    (a, b) => a - b,
  )
  return (
    <WheelPopover up={up} align="right">
      <Wheel
        items={HOURS}
        value={h}
        fallback="10"
        label="godzina"
        className="w-12"
        onPick={(key) => {
          const hour = key === NONE ? undefined : key
          setH(hour)
          onTime(hour ? `${hour}:${m}` : undefined)
        }}
      />
      <Wheel
        items={minutes.map((k) => ({ key: k, label: k }))}
        value={m}
        label="minuty"
        className="w-12"
        onPick={(key) => {
          setM(key)
          // Bez godziny same minuty niczego nie zapisują.
          if (h) onTime(`${h}:${key}`)
        }}
      />
      {showDuration && (
        <Wheel
          items={[
            { key: NONE, label: '—' },
            ...durations.map((d) => ({ key: String(d), label: formatDuration(d) })),
          ]}
          value={durationMin ? String(durationMin) : undefined}
          fallback="60"
          label="czas trwania"
          className="w-28 border-l border-line"
          onPick={(key) => onDuration(key === NONE ? undefined : Number(key))}
        />
      )}
    </WheelPopover>
  )
}
