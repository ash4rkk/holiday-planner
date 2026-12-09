'use client'

import { CARD_SIZE, type CardSnapshot } from '@planer/core'
import type { Node, NodeProps } from '@xyflow/react'
import { BedDouble } from 'lucide-react'
import { memo } from 'react'
import { cx } from '@/components/ui'
import { useBoard } from './board-context'

export type StayNodeType = Node<
  {
    card: CardSnapshot
    nights: number
    /** Nakłada się z innym noclegiem (drugi rząd). */
    clash: boolean
    /** Belka zaczyna się przed pierwszym narysowanym dniem albo kończy za ostatnim. */
    cutStart: boolean
    cutEnd: boolean
  },
  'stay'
>

const nightsLabel = (n: number) => (n === 1 ? '1 noc' : n < 5 ? `${n} noce` : `${n} nocy`)

/** Wysokość klamry pod kaflem (z dzióbkiem); kafel zajmuje resztę wysokości węzła. */
const BRACE = 14

/**
 * Nocleg nad dniami, które obejmuje: kafel karty na środku (nazwa, liczba nocy, zameldowanie), a pod
 * nim klamra przez wszystkie noce pobytu. Obcięta z boku (pobyt zaczyna się przed pierwszym
 * narysowanym dniem albo kończy za ostatnim) nie ma tam haczyka. Dotknięcie kafla otwiera kartę
 * noclegu; prawy klik i przytrzymanie — jej menu.
 */
export const StayNode = memo(function StayNode({ data, width = 0 }: NodeProps<StayNodeType>) {
  const board = useBoard()
  const { card, nights, clash, cutStart, cutEnd } = data
  const w = Math.max(width, 24)
  const mid = w / 2
  const y = 2
  const h = BRACE - 2
  // Klamra: haczyki w dół na końcach, dzióbek w górę pod kaflem.
  const brace = [
    cutStart ? `M0 ${y + 6}` : `M1 ${h} V${y + 6} Q1 ${y + 4} 5 ${y + 4}`,
    `H${mid - 8} Q${mid - 2} ${y + 4} ${mid} ${y - 1} Q${mid + 2} ${y + 4} ${mid + 8} ${y + 4}`,
    cutEnd ? `H${w}` : `H${w - 5} Q${w - 1} ${y + 4} ${w - 1} ${y + 6} V${h}`,
  ].join(' ')
  return (
    <div className="pointer-events-none flex size-full flex-col items-center">
      <button
        type="button"
        onClick={() => board.openCard(card.id)}
        onContextMenu={(e) => {
          e.preventDefault()
          board.openMenu(card.id, e.clientX, e.clientY)
        }}
        aria-label={`nocleg ${card.title || card.location?.name || ''}, ${nightsLabel(nights)}`}
        style={{ width: Math.min(CARD_SIZE.w, w) }}
        className={cx(
          'nopan nodrag pointer-events-auto flex min-h-0 flex-1 items-center gap-2 overflow-hidden rounded-island border bg-panel px-3 text-left text-sm text-plum transition-colors hover:bg-raised',
          clash ? 'border-red' : 'border-plum/60',
          card.skipped && 'line-through opacity-50',
        )}
      >
        <BedDouble className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block truncate font-bold">
            {card.title || card.location?.name || 'nocleg'}
          </span>
          <span className="block truncate text-xs text-plum/80">
            {clash ? '● nakłada się' : nightsLabel(nights)}
            {card.time && ` · od ${card.time}`}
          </span>
        </span>
      </button>
      <svg
        width={w}
        height={BRACE}
        viewBox={`0 0 ${w} ${BRACE}`}
        aria-hidden="true"
        className={cx('shrink-0 overflow-visible', clash ? 'text-red' : 'text-plum')}
      >
        <path
          d={brace}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
})
