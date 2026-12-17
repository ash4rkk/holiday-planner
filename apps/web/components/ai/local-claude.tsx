'use client'

import type { AiSource } from '@planer/core'
import { useCallback, useEffect, useState } from 'react'
import { cx } from '@/components/ui'
import { saveLocalClaude } from '@/lib/ai/local/actions'
import type { LocalClaudeStatus } from '@/lib/ai/local/setting'

// Lokalny Claude w interfejsie: przełącznik osoby (zapis na serwerze, dla profilu) i kropka
// połączenia. Bez sekretu na serwerze (`configured: false`) nic się nie pokazuje.

type LocalClaudeState = LocalClaudeStatus

const POLL_MS = 15_000

/** Znaczek przy odpowiedzi czatu i szkicu: czym poszło. */
export const sourceLabel = (source: AiSource) => (source === 'local' ? 'lokalny Claude' : 'API')

/**
 * Stan lokalnego Claude: raz na wejściu, a gdy funkcja jest skonfigurowana — co 15 s przy widocznej
 * karcie (kropka połączenia, ponowienie importu). Bez sekretu na serwerze jedno zapytanie i koniec.
 */
export function useLocalClaude() {
  const [state, setState] = useState<LocalClaudeState | null>(null)
  const refresh = useCallback(async () => {
    const res = await fetch('/api/ai/local', { cache: 'no-store' }).catch(() => null)
    if (res?.ok) setState((await res.json()) as LocalClaudeState)
  }, [])
  const configured = state?.configured === true
  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    if (!configured) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [configured, refresh])
  const setEnabled = useCallback(async (enabled: boolean) => {
    setState((s) => (s ? { ...s, enabled } : s))
    const saved = await saveLocalClaude(enabled).catch(() => null)
    setState((s) => saved ?? (s ? { ...s, enabled: !enabled } : s))
  }, [])
  return { state, setEnabled, refresh }
}

/** Kropka „połączony / niepołączony” — zieleń albo wygaszony tekst (brak połączenia to nie błąd). */
function LocalDot({ connected }: { connected: boolean }) {
  return (
    <span
      className={cx(
        'inline-block size-2 shrink-0 rounded-full',
        connected ? 'bg-green' : 'bg-subtle',
      )}
      aria-hidden="true"
    />
  )
}

/** Przełącznik „lokalny Claude” z kropką połączenia (ustawienia AI, czat; tylko przy `configured`). */
export function LocalClaudeToggle({
  state,
  onChange,
  compact = false,
}: {
  state: LocalClaudeState
  onChange: (enabled: boolean) => void
  compact?: boolean
}) {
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
          {state.connected ? 'połączony' : 'niepołączony'}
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
          `w tym miesiącu: ${answers} ${answers === 1 ? 'odpowiedź' : 'odpowiedzi'} czatu · poza limitem miesięcznym · `}
        gdy komputer jest wyłączony, nic nie idzie po cichu przez API
      </p>
    </section>
  )
}
