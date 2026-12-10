import { formatDateSpan } from '@planer/core'
import type { Trip } from '@planer/core/db'
import Link from 'next/link'
import { type ReactNode, ViewTransition } from 'react'
import { Flag } from './flag'
import { TripSettingsLink } from './trip-settings-link'

/** Wiersz wyjazdu; `countdown` (dni do wyjazdu) jako duża liczba z lewej, `note` pod datami. */
export function TripRow({
  trip,
  countdown,
  note,
}: {
  trip: Trip
  countdown?: number
  note?: ReactNode
}) {
  return (
    <div className="island relative flex items-stretch transition-colors hover:border-accent">
      <Link
        href={`/trips/${trip.id}/today`}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-3"
      >
        {countdown !== undefined && (
          <div className="flex min-w-10 flex-col items-center leading-tight">
            <span className="text-xl font-bold text-accent">{countdown}</span>
            <span className="text-xs text-subtle">{countdown === 1 ? 'dzień' : 'dni'}</span>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <ViewTransition name={`trip-flag-${trip.id}`}>
              <span className="flex shrink-0">
                <Flag country={trip.country} className="h-3 w-[18px]" />
              </span>
            </ViewTransition>
            <ViewTransition name={`trip-${trip.id}`}>
              <p className="truncate font-bold">{trip.title}</p>
            </ViewTransition>
          </div>
          <p className="text-xs text-subtle">
            {formatDateSpan(trip.startDate, trip.endDate)}
            {trip.currencies.length > 0 && ` · ${trip.currencies.join(', ')}`}
          </p>
          {note}
        </div>
      </Link>
      <TripSettingsLink tripId={trip.id} className="h-auto self-stretch border-l border-line" />
    </div>
  )
}
