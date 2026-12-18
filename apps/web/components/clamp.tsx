'use client'

import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { cx } from './ui'

// Osobny plik z „use client”: `ui.tsx` importują też komponenty serwerowe, a tu są hooki.

/**
 * Tekst ucięty do trzech wierszy z „…więcej”; przycisk pojawia się tylko, gdy coś naprawdę ucięto.
 */
export function Clamp({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && !open) setCut(el.scrollHeight > el.clientHeight + 1)
  })
  return (
    <span className={cx('block min-w-0', className)}>
      <span ref={ref} className={cx('block break-words', !open && 'line-clamp-3')}>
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
