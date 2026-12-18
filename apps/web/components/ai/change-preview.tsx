'use client'

import {
  CARD_TYPE_LABELS,
  type CardChange,
  type CardSnapshot,
  changePreview,
  type ProposalDecision,
} from '@planer/core'
import { Check } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { TYPE_STYLE } from '@/components/card/type-style'
import { cx } from '@/components/ui'
import { useHideWhenInactive } from '@/lib/use-hide-when-inactive'
import { useSheet } from '@/lib/use-sheet'

/** Wiersze, które podgląd pokazuje w treści karty, a nie jako „było → będzie”. */
const IN_TEXT = new Set(['linia', 'dopisek', 'tytuł'])

/**
 * Tekst ucięty do kilku wierszy z „…więcej”; przycisk pojawia się tylko, gdy coś naprawdę ucięto.
 */
export function Clamp({
  children,
  lines = 3,
  className,
}: {
  children: ReactNode
  lines?: 2 | 3 | 4
  className?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && !open) setCut(el.scrollHeight > el.clientHeight + 1)
  })
  return (
    <span className={cx('block min-w-0', className)}>
      <span
        ref={ref}
        className={cx(
          'block break-words',
          !open && { 2: 'line-clamp-2', 3: 'line-clamp-3', 4: 'line-clamp-4' }[lines],
        )}
      >
        {children}
      </span>
      {cut && !open && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setOpen(true)
          }}
          className="hit text-xs text-accent"
        >
          …więcej
        </button>
      )}
    </span>
  )
}

/**
 * Szybki podgląd karty ze zmianą od AI: arkusz od dołu nad czatem, cała treść tylko do odczytu,
 * zmieniana linia przekreślona z nową pod nią i przewinięta do widoku. Pola karty jako „było → będzie”.
 */
export function ChangePreviewSheet({
  card,
  change,
  lines,
  rows,
  state,
  warning,
  onApply,
  onSkip,
  onOpenCard,
  onClose,
}: {
  card: CardSnapshot
  change: CardChange
  /** Treść karty (`cardLines`). */
  lines: string[]
  /** Wiersze „było → będzie” z czatu. */
  rows: [string, string, string][]
  state?: ProposalDecision
  /** Ostrzeżenie nad przyciskami (np. karta zmieniona po propozycji). */
  warning?: ReactNode
  onApply: () => void
  onSkip: () => void
  onOpenCard: () => void
  onClose: () => void
}) {
  const { dismiss, sheet, backdrop, grip } = useSheet({ enabled: true, onClose })
  const wrap = useRef<HTMLDivElement>(null)
  useHideWhenInactive(wrap)
  const scroller = useRef<HTMLDivElement>(null)
  const marked = useRef<HTMLLIElement>(null)
  const preview = useMemo(() => changePreview(lines, change), [lines, change])
  const fields = rows.filter(([label]) => !IN_TEXT.has(label))
  const style = TYPE_STYLE[card.type]
  const Icon = style.icon

  // Zmiana w długiej treści: od razu przewinięta do widoku (na wysokość jednej trzeciej arkusza).
  useEffect(() => {
    const box = scroller.current
    const el = marked.current
    if (!box || !el) return
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
    box.scrollTop = Math.max(0, top - box.clientHeight / 3)
  }, [])

  // Esc zamyka sam podgląd; czat pod spodem zostaje (jego nasłuch jest na `document`).
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      dismiss()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [dismiss])

  const firstMark = preview.findIndex((l) => l.kind !== 'same')

  // Portal do `body`, nad czatem (`--z-panel`); `data-dismiss-keep`, żeby dotknięcie nie zamykało czatu.
  return createPortal(
    <div ref={wrap} data-dismiss-keep>
      <button
        ref={backdrop}
        type="button"
        tabIndex={-1}
        aria-label="zamknij podgląd"
        onClick={() => dismiss()}
        className="fixed inset-0 z-(--z-dialog) bg-bg/60"
      />
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label="podgląd zmiany"
        className="fixed inset-x-0 bottom-0 z-(--z-dialog) mx-auto flex max-h-[88dvh] max-w-xl flex-col rounded-t-island border-t border-line bg-bg after:absolute after:inset-x-0 after:top-full after:h-24 after:bg-bg"
      >
        <div {...grip} className="shrink-0 touch-none px-3">
          <div aria-hidden="true" className="flex h-6 items-center justify-center">
            <span className="h-1 w-10 rounded-full bg-line" />
          </div>
          <p className="flex items-center gap-2 pb-2">
            <Icon className={cx('size-4 shrink-0', style.text)} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-bold">{card.title || 'bez tytułu'}</span>
            <span className="text-2xs text-subtle">{CARD_TYPE_LABELS[card.type]}</span>
          </p>
        </div>

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {change.reason && <p className="mb-2 text-xs text-subtle">{change.reason}</p>}
          {fields.length > 0 && (
            <ul className="island mb-3 flex flex-col gap-1 p-2 text-sm">
              {fields.map(([label, before, after], i) => (
                // Etykiety się powtarzają („dzień” i „do pomysłów”).
                <li key={i} className="flex gap-2">
                  <span className="w-16 shrink-0 text-subtle">{label}</span>
                  <span className="min-w-0 flex-1 break-words">
                    {before && <span className="text-subtle line-through">{before}</span>}
                    {before && ' → '}
                    <span className="font-bold text-blue">{after}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {preview.length > 0 ? (
            <ul className="flex flex-col gap-1 text-sm leading-snug">
              {preview.map((line, i) => (
                <li
                  // Treść karty tylko do odczytu, kolejność się nie zmienia.
                  key={i}
                  ref={i === firstMark ? marked : undefined}
                  className={cx(
                    'rounded-small px-2 py-0.5',
                    line.kind === 'old' && 'text-subtle line-through',
                    line.kind === 'new' && 'bg-blue/10 text-text',
                    line.kind === 'same' && 'text-muted',
                  )}
                >
                  <Clamp>{line.text || ' '}</Clamp>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-subtle">karta bez treści</p>
          )}
        </div>

        <div className="shrink-0 border-t border-line px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {!state && warning}
          {state ? (
            <p className="flex min-h-11 items-center gap-1 text-xs text-subtle">
              {state === 'applied' && <Check className="size-3.5" aria-hidden="true" />}
              {state === 'applied' ? 'zastosowano' : 'pominięto'}
              <button
                type="button"
                onClick={() => {
                  onOpenCard()
                  dismiss()
                }}
                className="press ml-auto min-h-11 px-2 text-sm text-accent"
              >
                otwórz kartę ›
              </button>
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => {
                  onApply()
                  dismiss()
                }}
                className="press min-h-11 rounded-small bg-blue text-sm font-bold text-bg"
              >
                zastosuj
              </button>
              <button
                type="button"
                onClick={() => {
                  onSkip()
                  dismiss()
                }}
                className="press min-h-11 rounded-small border border-line text-sm text-muted"
              >
                pomiń
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenCard()
                  dismiss()
                }}
                className="press min-h-11 rounded-small text-sm text-accent"
              >
                otwórz kartę ›
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
