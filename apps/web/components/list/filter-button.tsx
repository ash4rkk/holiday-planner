'use client'

import {
  CARD_STATUS_LABELS,
  CARD_STATUSES,
  CARD_TYPE_LABELS,
  CARD_TYPES,
  type CardStatus,
  type CardType,
} from '@planer/core'
import { SlidersHorizontal } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { StatusMark } from '@/components/card/status-mark'
import { TYPE_STYLE } from '@/components/card/type-style'
import { cx } from '@/components/ui'
import { useExit } from '@/lib/exit'
import { useDismiss } from '@/lib/use-dismiss'

/**
 * Filtry Listy w górnym pasku, obok lupy: okienko z typami i statusami. Gdy coś jest włączone,
 * przycisk ma odcień akcentu i kropkę — widać, że Lista jest przefiltrowana, także przy zamkniętym okienku.
 */
export function FilterButton({
  types,
  statuses,
  onToggleType,
  onToggleStatus,
  onClear,
}: {
  types: Set<CardType>
  statuses: Set<CardStatus>
  onToggleType: (t: CardType) => void
  onToggleStatus: (s: CardStatus) => void
  onClear: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(open, () => setOpen(false), ref)
  const exit = useExit('pop')
  const active = types.size + statuses.size

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={active ? `filtry, włączone: ${active}` : 'filtry'}
        title="filtry"
        className={cx(
          'press relative flex size-11 shrink-0 items-center justify-center rounded-inner',
          active ? 'bg-active text-accent' : 'text-muted hover:text-accent',
        )}
      >
        <SlidersHorizontal className="size-5" aria-hidden="true" />
        {active > 0 && (
          <span
            className="absolute top-2 right-2 size-2 rounded-full bg-accent"
            aria-hidden="true"
          />
        )}
      </button>
      {open && (
        <div
          ref={exit}
          role="group"
          aria-label="filtry"
          className="more-panel island fade-in shadow-float absolute top-full right-0 z-(--z-popover) mt-2 flex w-72 max-w-[calc(100vw-1rem)] flex-col gap-2 p-3 text-sm"
        >
          <span className="text-xs text-subtle italic">typ</span>
          <div className="flex flex-wrap gap-1">
            {CARD_TYPES.map((t) => {
              const Icon = TYPE_STYLE[t].icon
              return (
                <Chip key={t} on={types.has(t)} onClick={() => onToggleType(t)}>
                  <Icon
                    className={cx('size-4', !types.has(t) && TYPE_STYLE[t].text)}
                    aria-hidden="true"
                  />
                  {CARD_TYPE_LABELS[t]}
                </Chip>
              )
            })}
          </div>
          <span className="text-xs text-subtle italic">status</span>
          <div className="flex flex-wrap gap-1">
            {CARD_STATUSES.map((s) => (
              <Chip key={s} on={statuses.has(s)} onClick={() => onToggleStatus(s)}>
                <StatusMark status={s} />
                {CARD_STATUS_LABELS[s]}
              </Chip>
            ))}
          </div>
          {active > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="hit min-h-8 self-end font-bold text-accent"
            >
              wyczyść filtry
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'press flex min-h-11 items-center gap-1.5 rounded-full border px-3 transition-colors',
        on ? 'border-accent bg-active text-accent' : 'border-line text-muted hover:text-text',
      )}
    >
      {children}
    </button>
  )
}
