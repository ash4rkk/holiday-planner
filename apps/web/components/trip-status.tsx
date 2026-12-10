'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ProfilePhoto } from '@/components/profile/profile-photo'
import { cx } from '@/components/ui'
import {
  type PresenceUser,
  type SyncStatus,
  usePresence,
  useSyncStatus,
  useTrip,
} from '@/lib/yjs/trip-doc'

// Stan sync jako kropka w rogu zdjęcia; pełny opis w `aria-label` i `title`.
const STATUS: Record<SyncStatus, { label: string; dot: string }> = {
  live: { label: 'na żywo', dot: 'bg-green' },
  connecting: { label: 'łączenie…', dot: 'bg-subtle animate-pulse motion-reduce:animate-none' },
  offline: { label: 'offline · zmiany zapisane na telefonie', dot: 'bg-amber' },
  login: { label: 'sesja wygasła', dot: 'bg-red' },
}

/** Przycisk ustawień aplikacji w nagłówku wyjazdu: Twoje zdjęcie z kropką stanu sync w rogu. */
export function TripStatus() {
  const status = useSyncStatus()
  const { user } = useTrip()
  // Kto jeszcze jest w wyjeździe — tylko dla czytnika ekranu; zdjęcie w pasku jest jedno.
  const others = usePresence<{ user: PresenceUser }>().filter((o) => o.user.name !== user.name)
  const { label, dot } = STATUS[status]
  const from = usePathname()
  const with_ = others.length ? ` · jest też ${others.map((o) => o.user.name).join(', ')}` : ''

  return (
    <Link
      href={`/settings?from=${encodeURIComponent(from)}`}
      aria-label={`ustawienia aplikacji · ${label}${with_}`}
      title={label}
      className="press flex size-11 shrink-0 items-center justify-center"
    >
      <span className="relative size-8">
        <ProfilePhoto name={user.name} className="size-8 overflow-hidden rounded-full text-xs" />
        <span
          className={cx(
            'absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-panel',
            dot,
          )}
          aria-hidden="true"
        />
      </span>
    </Link>
  )
}

/** Wygasła sesja Cloudflare Access: zmiany są w telefonie, wystarczy przeładować i się zalogować. */
export function SessionBanner() {
  const status = useSyncStatus()
  if (status !== 'login') return null
  return (
    <a
      href={typeof window === 'undefined' ? '/' : window.location.pathname}
      className="island fixed inset-x-1 top-[calc(env(safe-area-inset-top)+56px)] z-(--z-sheet) flex min-h-11 items-center gap-2 border-red px-4 text-sm"
    >
      <span className="text-red">●</span>
      <span className="flex-1">sesja wygasła — zmiany są bezpieczne na telefonie</span>
      <span className="font-bold text-accent">zaloguj ›</span>
    </a>
  )
}
