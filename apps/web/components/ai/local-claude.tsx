'use client'

import { useCallback, useEffect, useState } from 'react'
import { cx } from '@/components/ui'

// Lokalny Claude w interfejsie: przełącznik osoby (zapis na serwerze, dla profilu) i kropka
// połączenia. Bez sekretu na serwerze (`configured: false`) nic się nie pokazuje.

export type LocalClaudeState = { configured: boolean; connected: boolean; enabled: boolean }

const POLL_MS = 15_000

/** Stan lokalnego Claude odświeżany co 15 s, gdy karta jest widoczna. */
export function useLocalClaude() {
  const [state, setState] = useState<LocalClaudeState | null>(null)
  const refresh = useCallback(async () => {
    const res = await fetch('/api/ai/local', { cache: 'no-store' }).catch(() => null)
    if (res?.ok) setState((await res.json()) as LocalClaudeState)
  }, [])
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])
  const setEnabled = useCallback(async (enabled: boolean) => {
    setState((s) => (s ? { ...s, enabled } : s))
    const res = await fetch('/api/ai/local', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled }),
    }).catch(() => null)
    if (res?.ok) setState((await res.json()) as LocalClaudeState)
    else setState((s) => (s ? { ...s, enabled: !enabled } : s))
  }, [])
  return { state, setEnabled, refresh }
}

/** Kropka „połączony / niepołączony” — zieleń albo wygaszony tekst (brak połączenia to nie błąd). */
export function LocalDot({ connected, className }: { connected: boolean; className?: string }) {
  return (
    <span
      className={cx(
        'inline-block size-2 shrink-0 rounded-full',
        connected ? 'bg-green' : 'bg-subtle',
        className,
      )}
      aria-hidden="true"
    />
  )
}

export const connectionLabel = (connected: boolean) => (connected ? 'połączony' : 'niepołączony')

/** Przełącznik „lokalny Claude” z kropką połączenia (ustawienia AI, czat). */
export function LocalClaudeToggle({
  state,
  onChange,
  compact = false,
}: {
  state: LocalClaudeState
  onChange: (enabled: boolean) => void
  compact?: boolean
}) {
  if (!state.configured) return null
  return (
    <label className={cx('flex min-h-11 items-center gap-3', compact ? 'text-xs' : 'text-sm')}>
      <input
        type="checkbox"
        checked={state.enabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 accent-[var(--accent)]"
      />
      <span className="flex min-w-0 flex-col">
        lokalny Claude
        <span className="flex items-center gap-1.5 text-xs text-subtle">
          <LocalDot connected={state.connected} />
          {connectionLabel(state.connected)}
          {!compact && ' · odpowiedzi z subskrypcji na komputerze, bez kosztu API'}
        </span>
      </span>
    </label>
  )
}

/** Sekcja w ustawieniach AI: przełącznik i liczba odpowiedzi lokalnego Claude w miesiącu. */
export function LocalClaudeSettings({ answers }: { answers?: number }) {
  const { state, setEnabled } = useLocalClaude()
  if (!state?.configured) return null
  return (
    <section className="island flex flex-col gap-1 p-4 text-sm">
      <LocalClaudeToggle state={state} onChange={(on) => void setEnabled(on)} />
      <p className="text-xs text-subtle">
        {answers !== undefined &&
          `w tym miesiącu: ${answers} ${answers === 1 ? 'odpowiedź' : 'odpowiedzi'} · poza limitem miesięcznym · `}
        gdy komputer jest wyłączony, nic nie idzie po cichu przez API
      </p>
    </section>
  )
}
