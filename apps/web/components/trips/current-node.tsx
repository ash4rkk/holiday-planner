'use client'

import { daysBetween, formatAmount, formatDateSpan } from '@planer/core'
import type { Trip } from '@planer/core/db'
import { Clock } from 'lucide-react'
import Link from 'next/link'
import { type ReactNode, useEffect, useState, ViewTransition } from 'react'
import { TripSettingsLink } from '@/components/trips/trip-settings-link'
import { useWeather, weatherIcon } from '@/components/weather'
import type { TripSummary } from '@/lib/trip-summary'

/** Minuty różnicy między strefą wyjazdu a strefą urządzenia. */
function offsetMinutes(timezone: string, now: Date): number {
  const at = (tz?: string) => Date.parse(now.toLocaleString('en-US', { timeZone: tz }))
  return Math.round((at(timezone) - at()) / 60_000)
}

/** Godzina w strefie wyjazdu, odświeżana co minutę (dopiero po stronie klienta). */
function useLocalTime(timezone: string) {
  const [now, setNow] = useState<Date>()
  useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])
  if (!now) return undefined
  const time = new Intl.DateTimeFormat('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(now)
  const diff = offsetMinutes(timezone, now)
  const h = diff / 60
  const shift = diff === 0 ? 'jak u ciebie' : `${h > 0 ? '+' : '−'}${Math.abs(h)} h`
  return { time, shift }
}

const pill = 'flex min-h-8 items-center gap-1.5 rounded-full border border-line px-3 text-sm'

/** Trwający wyjazd na osi roku: dzień, nazwa, pigułki (wydatki, pogoda, godzina tam) i „dziś”. */
export function CurrentNode({
  trip,
  summary,
  today,
  flag,
  note,
}: {
  trip: Trip
  summary: TripSummary
  today: string
  flag?: ReactNode
  note?: ReactNode
}) {
  const start = trip.startDate ?? today
  const dayNo = daysBetween(start, today) + 1
  const dayCount = daysBetween(start, trip.endDate ?? start) + 1
  const weather = useWeather(summary.place, trip.demoWeather ?? undefined)
  const local = useLocalTime(trip.timezone)
  const now = weather?.current
  const icon = now ? weatherIcon(now.code) : undefined
  const spend = summary.any
    ? formatAmount(
        summary.main ?? {
          value: summary.pln,
          currency: 'PLN',
          ...(summary.plnMax !== undefined && { max: summary.plnMax }),
        },
      )
    : undefined

  return (
    <div className="relative">
      <Link
        href={`/trips/${trip.id}/today`}
        className="press-soft island flex flex-col gap-2 border-accent p-3 transition-colors hover:border-accent-hover"
      >
        <div className="pr-10">
          <p className="text-xs text-accent">
            ● teraz · dzień {dayNo} z {dayCount}
          </p>
          <div className="flex min-w-0 items-center gap-2">
            <ViewTransition name={`trip-flag-${trip.id}`}>
              <span className="flex shrink-0">{flag}</span>
            </ViewTransition>
            <ViewTransition name={`trip-${trip.id}`}>
              <p className="truncate text-xl font-bold">{trip.title}</p>
            </ViewTransition>
          </div>
          <p className="text-xs text-subtle">{formatDateSpan(trip.startDate, trip.endDate)}</p>
          {note}
        </div>
        <div className="flex flex-wrap gap-1">
          {spend && <span className={`${pill} font-bold tabular-nums`}>{spend}</span>}
          {now && icon && (
            <span className={pill} title={icon.label}>
              <icon.icon className="size-4 text-muted" aria-hidden="true" />
              <span className="font-bold tabular-nums">{Math.round(now.temp)}°</span>
              <span className="sr-only">{icon.label}</span>
            </span>
          )}
          {local && (
            <span className={pill} title="godzina na miejscu">
              <Clock className="size-4 text-muted" aria-hidden="true" />
              <span className="font-bold tabular-nums">{local.time}</span>
              <span className="text-xs text-muted">{local.shift}</span>
            </span>
          )}
          <span className={`${pill} ml-auto border-accent bg-active font-bold text-accent`}>
            dziś ›
          </span>
        </div>
      </Link>
      <TripSettingsLink tripId={trip.id} className="absolute top-1.5 right-1.5" />
    </div>
  )
}
