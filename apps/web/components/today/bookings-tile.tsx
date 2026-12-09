'use client'

import { bookingSummary, type CardSnapshot, formatShortDate } from '@planer/core'
import { ChevronRight } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { TYPE_STYLE } from '@/components/card/type-style'
import { Drawer } from '@/components/drawer'
import { Ring } from '@/components/packing/packing-ui'
import { cx } from '@/components/ui'
import { useHideWhenInactive } from '@/lib/use-hide-when-inactive'

/**
 * Rezerwacje wyjazdu jako kafelek obok biletów i pakowania: pierścień i „3 z 4”. Dotknięcie
 * otwiera drawer z tym, co zostało (od najpilniejszego), i z tym, co już zarezerwowane; wiersz
 * otwiera kartę. Bez kart wymagających rezerwacji kafelka nie ma.
 */
export function BookingsTile({
  cards,
  today,
  onOpen,
  className,
}: {
  cards: CardSnapshot[]
  today: string
  onOpen: (id: string) => void
  className?: string
}) {
  const { booked, total, todo } = useMemo(() => bookingSummary(cards, today), [cards, today])
  const [open, setOpen] = useState(false)
  const portal = useRef<HTMLDivElement>(null)
  useHideWhenInactive(portal)
  if (!total) return null
  const done = booked === total

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          'island press flex min-h-11 min-w-0 items-center gap-2 p-3 text-left hover:border-accent',
          className,
        )}
      >
        <Ring value={booked} total={total} size={22} stroke={3} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">rezerwacje</span>
          <span className={cx('block truncate text-xs', done ? 'text-green' : 'text-subtle')}>
            {done ? '• wszystko' : `${booked} z ${total}`}
          </span>
        </span>
      </button>
      {open &&
        createPortal(
          <div ref={portal}>
            <Drawer title="rezerwacje" onClose={() => setOpen(false)}>
              <BookingsList
                cards={cards}
                todo={todo}
                summary={done ? '• wszystko zarezerwowane' : `${booked} z ${total} zarezerwowane`}
                booked={booked}
                total={total}
                onOpen={(id) => {
                  setOpen(false)
                  onOpen(id)
                }}
              />
            </Drawer>
          </div>,
          document.body,
        )}
    </>
  )
}

function BookingsList({
  cards,
  todo,
  summary,
  booked,
  total,
  onOpen,
}: {
  cards: CardSnapshot[]
  todo: ReturnType<typeof bookingSummary>['todo']
  summary: string
  booked: number
  total: number
  onOpen: (id: string) => void
}) {
  // Zarezerwowane w kolejności dni; te same reguły co w `bookingSummary` (plan, bez wariantów).
  const done = cards
    .filter(
      (c) =>
        c.status === 'booked' && c.date && !c.deletedAt && !c.skipped && !c.variantOf && !c.aiDraft,
    )
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  const byId = new Map(cards.map((c) => [c.id, c]))

  return (
    <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-1 pb-8">
      <div className="flex items-center gap-3 px-3 pt-2">
        <Ring value={booked} total={total} size={40} stroke={4} />
        <p className="text-sm text-muted">{summary}</p>
      </div>
      {todo.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="px-3 pt-2 text-xs text-subtle italic">do zarezerwowania</h3>
          <ul className="island p-1">
            {todo.map((r) => (
              <Row key={r.id} card={byId.get(r.id)} title={r.title} onOpen={() => onOpen(r.id)}>
                <span
                  className={cx(
                    'shrink-0 text-xs',
                    r.late ? 'text-red' : r.soon ? 'text-amber' : 'text-subtle',
                  )}
                >
                  {r.late ? `po terminie · ${r.label.replace(/^do /, '')}` : r.label}
                </span>
              </Row>
            ))}
          </ul>
        </section>
      )}
      {done.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="px-3 pt-2 text-xs text-subtle italic">zarezerwowane</h3>
          <ul className="island p-1">
            {done.map((c) => (
              <Row key={c.id} card={c} title={c.title} onOpen={() => onOpen(c.id)}>
                <span className="shrink-0 text-xs text-green">
                  • {formatShortDate(c.date as string)}
                </span>
              </Row>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Row({
  card,
  title,
  onOpen,
  children,
}: {
  card: CardSnapshot | undefined
  title: string
  onOpen: () => void
  children: React.ReactNode
}) {
  const Icon = card ? TYPE_STYLE[card.type].icon : undefined
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="press flex min-h-11 w-full items-center gap-2 rounded-inner px-2 text-left hover:bg-raised"
      >
        {Icon && card && (
          <Icon className={cx('size-4 shrink-0', TYPE_STYLE[card.type].text)} aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 truncate text-sm">{title || 'bez tytułu'}</span>
        {children}
        <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
      </button>
    </li>
  )
}
