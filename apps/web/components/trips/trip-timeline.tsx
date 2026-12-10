import { formatDateSpan } from '@planer/core'
import type { LeavePeriod, Trip } from '@planer/core/db'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { PendingMark } from '@/components/leave/day-cell'
import { leaveCellClass, personLabel, whoOf } from '@/components/leave/model'
import { ProfilePhoto } from '@/components/profile/profile-photo'
import { CurrentNode } from '@/components/trips/current-node'
import { Flag } from '@/components/trips/flag'
import { TripRow } from '@/components/trips/trip-row'
import { cx } from '@/components/ui'
import type { TripSummary } from '@/lib/trip-summary'
import type { TimelineEntry } from '@/lib/trip-timeline'

/** Zatwierdzony urlop: oboje w akcencie, osoby w swoich kolorach (jak w planerze). */
const TONE = [
  { box: 'border-accent/50 bg-accent/15', text: 'text-accent' },
  { box: 'border-person-a/50 bg-person-a/15', text: 'text-person-a' },
  { box: 'border-person-b/50 bg-person-b/15', text: 'text-person-b' },
]

/** „za 16 dni”, „jutro”, „od dziś”; dalej niż dwa miesiące w miesiącach („za ok. 8 mies.”). */
function countdownText(n: number): string {
  if (n <= 0) return 'od dziś'
  if (n === 1) return 'jutro'
  if (n > 60) return `za ok. ${Math.round(n / 30.4)} mies.`
  return `za ${n} dni`
}

/** Awatary osób na urlopie: oboje = dwa nachodzące na siebie, jedna osoba = jeden. */
function Who({
  who,
  persons,
  size = 'size-7',
}: {
  who: string | null
  persons: string[]
  size?: string
}) {
  const names = who === null ? persons : [who]
  if (!names.length) return <span className="text-xs">{personLabel(who)}</span>
  return (
    <span className="flex shrink-0 -space-x-2" title={personLabel(who)}>
      {names.map((n) => (
        <ProfilePhoto
          key={n}
          name={n}
          className={cx(size, 'overflow-hidden rounded-full border-2 border-panel text-2xs')}
        />
      ))}
      <span className="sr-only">{personLabel(who)}</span>
    </span>
  )
}

/** Kto ma urlop w czasie wyjazdu: „urlop” i awatary. */
function LeaveNote({ leave, persons }: { leave: LeavePeriod[]; persons: string[] }) {
  if (!leave.length) return null
  return (
    <p className="mt-1 flex items-center gap-1.5 text-xs text-subtle">
      urlop
      <Who who={whoOf(leave) ?? null} persons={persons} size="size-5" />
    </p>
  )
}

/**
 * Oś roku na /trips: pionowa linia z podpisami miesięcy, na niej trwający wyjazd (pełna kropka),
 * nadchodzące (pusta) i urlop bez wyjazdu (kwadrat w kolorze osoby) z „+ wyjazd w tym terminie”.
 */
export function TripTimeline({
  entries,
  summaries,
  leaveDays,
  persons,
  today,
}: {
  entries: TimelineEntry<Trip, LeavePeriod>[]
  summaries: Map<string, TripSummary>
  /** Dni urlopu okresu do podpisu („3 dni”, „Arek 3 · Wera 4”). */
  leaveDays: Map<string, string>
  persons: string[]
  today: string
}) {
  if (!entries.length) return null
  return (
    <ol className="relative mt-1 flex flex-col gap-2">
      <span
        aria-hidden="true"
        className="absolute top-3 bottom-3 left-[3.625rem] w-px -translate-x-1/2 bg-line"
      />
      {entries.map((e) => {
        const key = e.kind === 'trip' ? e.trip.id : `leave-${e.period.id}`
        let dot: ReactNode
        let body: ReactNode
        let above: string | undefined
        if (e.kind === 'trip') {
          const note = <LeaveNote leave={e.leave} persons={persons} />
          const summary = summaries.get(e.trip.id)
          if (e.current && summary) {
            dot = <span className="size-3.5 rounded-full bg-accent ring-4 ring-accent/20" />
            body = (
              <CurrentNode
                trip={e.trip}
                summary={summary}
                today={today}
                note={note}
                flag={<Flag country={e.trip.country} className="h-[15px] w-[22px]" />}
              />
            )
          } else {
            dot = <span className="size-3 rounded-full border-2 border-accent bg-bg" />
            above = e.trip.startDate ? countdownText(e.countdown ?? 0) : 'bez terminu'
            body = <TripRow trip={e.trip} note={note} />
          }
        } else {
          const p = e.period
          const who = p.person
          // Do zatwierdzenia: jasny kwadrat z kolorem osoby, jak dzień w planerze urlopów.
          dot = (
            <span
              className={cx('size-3 rounded-[3px]', leaveCellClass(who, persons, p.approved))}
            />
          )
          above = countdownText(e.countdown)
          // Zatwierdzony: pełne tło i ramka w kolorze osoby. Do zatwierdzenia: przerywana ramka,
          // przygaszony tekst i pusta kropka — tak samo jak w planerze urlopów.
          const tone = TONE[who === null ? 0 : persons.indexOf(who) === 1 ? 2 : 1] as {
            box: string
            text: string
          }
          body = (
            <div
              className={cx(
                'flex items-center gap-3 rounded-island border py-1 pr-1 pl-2',
                p.approved ? tone.box : 'border-dashed border-line',
              )}
            >
              <Who who={who} persons={persons} />
              <div className="min-w-0 flex-1 py-1">
                <p
                  className={cx(
                    'flex items-center gap-1.5 text-sm',
                    p.approved ? cx('font-bold', tone.text) : 'text-muted',
                  )}
                >
                  {!p.approved && <PendingMark />}
                  urlop
                  {!p.approved && (
                    <span className="font-normal text-subtle">· do zatwierdzenia</span>
                  )}
                </p>
                <p className="text-xs text-subtle">
                  {formatDateSpan(p.startDate, p.endDate)}
                  {leaveDays.get(p.id) && ` · ${leaveDays.get(p.id)}`}
                </p>
              </div>
              <Link
                href={`/trips/new?start=${p.startDate}&end=${p.endDate}`}
                className="press flex min-h-11 shrink-0 items-center rounded-island px-3 text-sm text-accent hover:bg-active"
              >
                + wyjazd
              </Link>
            </div>
          )
        }
        return (
          <li key={key} className="grid grid-cols-[2.75rem_1.25rem_minmax(0,1fr)] gap-x-1">
            <span
              className={cx(
                'flex flex-col items-end text-xs leading-tight text-subtle',
                above ? 'pt-8' : 'pt-3.5',
              )}
            >
              {e.month?.split(' ').map((part) => (
                <span key={part} className={part.length === 4 ? 'text-2xs' : undefined}>
                  {part}
                </span>
              ))}
            </span>
            <span className={cx('relative flex justify-center', above ? 'pt-9' : 'pt-4')}>
              {dot}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              {above && <span className="px-1 pt-2 text-xs text-subtle italic">{above}</span>}
              {body}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
