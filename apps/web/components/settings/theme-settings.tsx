'use client'

import { Monitor } from 'lucide-react'
import { useTheme } from 'next-themes'
import { type ReactNode, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { cx } from '@/components/ui'
import { THEMES } from '@/lib/themes'
import { setDust, useDust } from '@/lib/use-dust'

/**
 * Podgląd motywu: element z własnym `data-theme`, więc tokeny z globals.css biorą kolory tego
 * motywu, a nie bieżącego — bez kolorów wpisanych w komponent.
 */
function ThemeSwatch({ id }: { id: string }) {
  return (
    <span
      data-theme={id}
      className="flex h-9 w-full items-end gap-1 rounded-[4px] bg-bg p-1.5"
      aria-hidden="true"
    >
      <span className="flex h-full flex-1 flex-col justify-center gap-1 rounded-[3px] bg-panel px-1.5">
        <span className="h-1 w-3/4 rounded-full bg-text" />
        <span className="h-1 w-1/2 rounded-full bg-subtle" />
      </span>
      <span className="size-3 shrink-0 rounded-full bg-accent" />
    </span>
  )
}

/** Motyw aplikacji — jedyne miejsce, w którym się go zmienia. */
export function ThemeSettings() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const choose = (next: string) => {
    // Przenikanie całego ekranu; bez wsparcia przeglądarki zmiana od razu.
    if (document.startViewTransition)
      document.startViewTransition(() => flushSync(() => setTheme(next)))
    else setTheme(next)
  }

  const option = (value: string, label: string, preview: ReactNode) => {
    const on = mounted && theme === value
    return (
      <button
        key={value}
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => choose(value)}
        className={cx(
          'press flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-small border p-1.5 text-xs transition-colors',
          on ? 'border-accent bg-raised text-accent' : 'border-line text-muted hover:text-accent',
        )}
      >
        {preview}
        {label}
      </button>
    )
  }

  return (
    <section className="island flex flex-col gap-2 p-4 text-sm">
      <p className="font-bold">motyw</p>
      <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="motyw">
        {option(
          'system',
          'jak w systemie',
          <span className="flex h-9 w-full items-center justify-center" aria-hidden="true">
            <Monitor className="size-5" />
          </span>,
        )}
        {THEMES.map((t) => option(t.id, t.label, <ThemeSwatch id={t.id} />))}
      </div>
      <p className="text-xs text-subtle">„jak w systemie” przełącza między jasnym i ciemnym.</p>
      <DustToggle />
    </section>
  )
}

/** „Pył w tle” na tym urządzeniu: animacja zużywa trochę baterii, więc da się ją wyłączyć. */
function DustToggle() {
  const on = useDust()
  return (
    <label className="mt-2 flex min-h-11 items-center gap-3 border-line border-t pt-2">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => setDust(e.target.checked)}
        className="size-5 accent-[var(--accent)]"
      />
      <span className="flex flex-col">
        pył w tle
        <span className="text-xs text-subtle">
          drobinki unoszące się za kartami; przy „ogranicz ruch” stoją
        </span>
      </span>
    </label>
  )
}
