'use client'

import {
  CARD_TYPE_LABELS,
  CARD_TYPES,
  type CardType,
  formatShortDate,
  parseShared,
} from '@planer/core'
import { Check, MapPin, Paperclip, Plus } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useKeyboardInset } from '@/components/card/format-toolbar'
import { TYPE_STYLE } from '@/components/card/type-style'
import { MiniMap } from '@/components/map/mini-map'
import { buttonClass, cx, inputClass } from '@/components/ui'
import { enqueueImport } from '@/lib/ai-import'
import type { ResolvedPlace } from '@/lib/maps-resolve'
import { flushOutbox } from '@/lib/outbox'
import { type OutboxShare, type PendingShare, randomId, shareStore } from '@/lib/share-store'
import { useSheet } from '@/lib/use-sheet'

type TripOption = { id: string; title: string; startDate: string | null; endDate: string | null }
type Place = NonNullable<OutboxShare['place']>
/** Rozwinięte miejsce z serwera; `noPin` — nazwy nie ustalił lokalny Claude, bo był niepołączony. */
type Resolved = ResolvedPlace

/** Do kolejki idzie samo miejsce, bez dopisku dla ekranu. */
function placeOnly({ noPin: _, ...place }: Resolved): Place {
  return place
}

/** Po dodaniu okno zamyka się samo (wraca do Map) — tyle czasu jest na „cofnij”. */
const CLOSE_AFTER_MS = 2000
/** Najdłużej czekamy na wysłanie przed zamknięciem; potem i tak wyśle je kolejka. */
const SEND_WAIT_MS = 3000

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Ekran po „Udostępnij → Planer”: arkusz od dołu z podglądem miejsca (mapa), wyborem wyjazdu
 * i typu karty. Po „do pomysłów” odliczanie z „cofnij”, potem okno się zamyka i Android wraca do
 * aplikacji, z której udostępniono. Gdy przeglądarka nie pozwala zamknąć okna — „gotowe”.
 */
export function ShareScreen({ trips }: { trips: TripOption[] }) {
  const router = useRouter()
  const params = useSearchParams()
  const keyboard = useKeyboardInset()
  const [share, setShare] = useState<PendingShare | null | undefined>(undefined)
  const [tripId, setTripId] = useState(trips[0]?.id ?? '')
  const [type, setType] = useState<CardType>('sight')
  const [note, setNote] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  // undefined = rozwijam, null = nie udało się (bez sieci albo to nie link do mapy)
  const [place, setPlace] = useState<Resolved | null | undefined>(undefined)
  const [phase, setPhase] = useState<'form' | 'sending' | 'done' | 'undoing' | 'left'>('form')
  const [offline, setOffline] = useState(false)
  const [message, setMessage] = useState<string>()
  const sent = useRef<{ clientKey: string; flushing: Promise<unknown> } | null>(null)

  // Najnowsze udostępnienie z service workera; bez SW — z parametrów adresu.
  useEffect(() => {
    const fromQuery = ['title', 'text', 'url'].some((k) => params.get(k))
    if (fromQuery) {
      setShare({
        id: 'query',
        title: params.get('title') ?? undefined,
        text: params.get('text') ?? undefined,
        url: params.get('url') ?? undefined,
        files: [],
        createdAt: Date.now(),
      })
      return
    }
    void shareStore
      .all('pending')
      .then((all) => setShare(all.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null))
      .catch(() => setShare(null))
  }, [params])

  const preview = share ? parseShared(share) : undefined
  const files = share?.files.length ?? 0

  // Podgląd z mapą: rozwinięte raz tutaj i wysłane razem z udostępnieniem, więc serwer nie pyta
  // Google drugi raz. Okolica wyjazdu pomaga przy nazwach bez współrzędnych w linku.
  useEffect(() => {
    if (!share || files || !navigator.onLine) {
      setPlace(null)
      return
    }
    const controller = new AbortController()
    setPlace(undefined)
    fetch('/api/maps/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: share.title, text: share.text, url: share.url, tripId }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<Resolved>) : null))
      .then((p) => setPlace(p?.name ? p : null))
      .catch(() => controller.signal.aborted || setPlace(null))
    return () => controller.abort()
  }, [share, files, tripId])

  const leave = useCallback(async () => {
    if (share && share.id !== 'query') await shareStore.delete('pending', share.id)
    // Anulowanie wraca tam, skąd udostępniono (Mapy). Zamknąć da się tylko okno otwarte
    // z udostępnienia — gdy przeglądarka odmówi, zostaje lista wyjazdów.
    window.close()
    await sleep(300)
    router.replace('/trips')
  }, [share, router])

  const { dismiss, sheet, backdrop, grip } = useSheet({ enabled: true, onClose: leave })
  const busy = phase !== 'form'

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && dismiss()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dismiss, busy])

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const submit = async () => {
    if (!share || !tripId) return
    setPhase('sending')
    setMessage(undefined)
    const clientKey = randomId()
    await shareStore.put('outbox', {
      clientKey,
      tripId,
      title: share.title,
      text: share.text,
      url: share.url,
      note: note.trim() || undefined,
      type,
      ...(place && { place: placeOnly(place) }),
      createdAt: Date.now(),
    })
    if (share.id !== 'query') await shareStore.delete('pending', share.id)
    setOffline(!navigator.onLine)
    sent.current = { clientKey, flushing: flushOutbox().catch(() => 0) }
    setPhase('done')
  }

  // Odliczanie: po 2 s (i wysłaniu, najwyżej 3 s więcej) okno się zamyka.
  useEffect(() => {
    if (phase !== 'done') return
    let cancelled = false
    const timer = setTimeout(async () => {
      await Promise.race([sent.current?.flushing, sleep(SEND_WAIT_MS)])
      if (cancelled) return
      window.close()
      // Zamknięcie dozwolone tylko oknu z jedną stroną w historii (otwartemu z udostępnienia).
      await sleep(400)
      if (!cancelled) setPhase('left')
    }, CLOSE_AFTER_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [phase])

  const undo = async () => {
    const current = sent.current
    if (!current || !share) return
    setPhase('undoing')
    // Najpierw koniec wysyłania — inaczej wpis dotarłby na serwer już po „cofnij”.
    await Promise.race([current.flushing, sleep(SEND_WAIT_MS)])
    const queued = (await shareStore.all('outbox')).some((o) => o.clientKey === current.clientKey)
    let problem: string | undefined
    if (queued) await shareStore.delete('outbox', current.clientKey)
    else {
      const res = await fetch(`/api/inbox?clientKey=${encodeURIComponent(current.clientKey)}`, {
        method: 'DELETE',
      }).catch(() => null)
      if (res?.status === 409) problem = 'już jest w pomysłach — usuń kartę w wyjeździe'
      else if (!res?.ok) problem = 'nie udało się cofnąć — usuń kartę w wyjeździe'
    }
    sent.current = null
    if (problem) {
      setMessage(problem)
      setPhase('left')
      return
    }
    // Udostępnienie wraca do poczekalni, więc można zmienić wyjazd albo typ i dodać jeszcze raz.
    if (share.id !== 'query') await shareStore.put('pending', share)
    setPhase('form')
  }

  // Pliki (bilet, paragon) → kolejka importu AI wyjazdu; przetworzy ją widok wyjazdu.
  const importFiles = async () => {
    if (!share || !tripId) return
    setPhase('sending')
    await enqueueImport(tripId, share.files)
    if (share.id !== 'query') await shareStore.delete('pending', share.id)
    router.replace(`/trips/${tripId}/list`)
  }

  if (share === undefined) return null
  const trip = trips.find((t) => t.id === tripId)
  const name = place?.name ?? preview?.name ?? 'miejsce z linku'
  const address = place?.address ?? preview?.address

  // Portal do `body`: w drzewie widoku arkusz przegrywał z dolnym menu (kontekst warstw wrappera).
  return createPortal(
    <>
      <button
        ref={backdrop}
        type="button"
        tabIndex={-1}
        aria-label="anuluj"
        onClick={() => !busy && dismiss()}
        className="fixed inset-0 z-(--z-sheet) bg-bg/60"
      />
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label="udostępnij do planera"
        className="fixed inset-x-0 bottom-0 z-(--z-sheet) mx-auto flex max-h-[92dvh] max-w-xl flex-col overflow-y-auto rounded-t-island border-t border-line bg-bg px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] after:absolute after:inset-x-0 after:top-full after:h-24 after:bg-bg"
        style={keyboard > 0 ? { bottom: keyboard } : undefined}
      >
        <div
          {...grip}
          aria-hidden="true"
          className="flex h-6 shrink-0 touch-none items-center justify-center"
        >
          <span className="h-1 w-10 rounded-full bg-line" />
        </div>

        {!share ? (
          <Empty onLeave={() => dismiss()} />
        ) : phase === 'done' || phase === 'undoing' || phase === 'left' ? (
          <Done
            phase={phase}
            title={trip?.title ?? 'wyjazd'}
            offline={offline}
            message={message}
            onUndo={undo}
            onOpen={() => router.replace(`/trips/${tripId}/board?ideas=1`)}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {files ? (
              <div className="island flex items-center gap-3 p-3 text-sm">
                <Paperclip className="size-5 shrink-0 text-accent" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate font-bold">
                    {share.files.map((f) => f.name).join(', ')}
                  </span>
                  <span className="text-xs text-subtle">
                    AI zrobi z {files === 1 ? 'niego' : 'nich'} szkic karty
                  </span>
                </span>
              </div>
            ) : (
              <>
                {place?.lat !== undefined && place.lng !== undefined ? (
                  <MiniMap lat={place.lat} lng={place.lng} className="h-28" />
                ) : (
                  <div
                    className={cx(
                      'flex h-28 items-center justify-center rounded-small border border-line bg-raised text-subtle',
                      place === undefined && 'animate-pulse',
                    )}
                  >
                    <MapPin className="size-6" aria-hidden="true" />
                  </div>
                )}
                <div className="px-1">
                  <p className="font-bold">{name}</p>
                  {address && <p className="text-xs text-subtle">{address}</p>}
                  {place?.noPin === 'local-unavailable' && (
                    <p className="text-xs text-subtle">bez pinezki · lokalny Claude niepołączony</p>
                  )}
                </div>
              </>
            )}

            <Row label="wyjazd">
              {trips.length === 0 && <p className="text-sm text-muted">● najpierw utwórz wyjazd</p>}
              {trips.map((t) => (
                <Chip key={t.id} on={tripId === t.id} onClick={() => setTripId(t.id)}>
                  <span className="font-bold">{t.title}</span>
                  {t.startDate && (
                    <span className="text-xs text-subtle">{formatShortDate(t.startDate)}</span>
                  )}
                </Chip>
              ))}
            </Row>

            {!files && (
              <Row label="typ">
                {CARD_TYPES.filter((t) => t !== 'note').map((t) => {
                  const Icon = TYPE_STYLE[t].icon
                  return (
                    <Chip key={t} on={type === t} onClick={() => setType(t)}>
                      <Icon
                        className={cx('size-4', type !== t && TYPE_STYLE[t].text)}
                        aria-hidden="true"
                      />
                      {CARD_TYPE_LABELS[t]}
                    </Chip>
                  )
                })}
              </Row>
            )}

            {noteOpen ? (
              <textarea
                autoFocus
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                maxLength={1000}
                aria-label="notatka"
                placeholder="np. polecała Ola, rezerwować z wyprzedzeniem"
                className={cx(inputClass, 'py-2')}
              />
            ) : (
              <button
                type="button"
                onClick={() => setNoteOpen(true)}
                className="hit flex min-h-8 items-center gap-1 self-start px-1 text-sm text-muted hover:text-accent"
              >
                <Plus className="size-4" aria-hidden="true" />
                notatka
              </button>
            )}

            <div className="grid grid-cols-[1fr_2fr] gap-1">
              <button type="button" onClick={() => dismiss()} className={buttonClass('island')}>
                anuluj
              </button>
              <button
                type="button"
                onClick={files ? importFiles : submit}
                disabled={!tripId || busy}
                className={buttonClass('primary')}
              >
                {files
                  ? phase === 'sending'
                    ? 'zapisuję…'
                    : 'szkic karty (AI)'
                  : phase === 'sending'
                    ? 'dodaję…'
                    : 'do pomysłów'}
              </button>
            </div>
          </div>
        )}
      </div>
    </>,
    document.body,
  )
}

/** Podpis sekcji i przewijany w bok wiersz chipów. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="px-1 text-xs text-subtle italic">{label}</span>
      <div className="-mx-3 flex gap-1 overflow-x-auto px-3 [scrollbar-width:none]">{children}</div>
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
        'press flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors',
        on ? 'border-accent bg-active text-accent' : 'border-line text-muted hover:text-text',
      )}
    >
      {children}
    </button>
  )
}

/** Po dodaniu: odliczanie do zamknięcia okna z „cofnij”, a gdy okna nie da się zamknąć — „gotowe”. */
function Done({
  phase,
  title,
  offline,
  message,
  onUndo,
  onOpen,
}: {
  phase: 'done' | 'undoing' | 'left'
  title: string
  offline: boolean
  message?: string
  onUndo: () => void
  onOpen: () => void
}) {
  const left = phase === 'left'
  return (
    <div className="flex flex-col gap-3 pb-1" aria-live="polite">
      <div className="flex items-center gap-3 px-1 pt-1">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-green/15 text-green">
          <Check className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block font-bold">dodane do pomysłów · {title}</span>
          <span className="text-xs text-subtle">
            {message ??
              (left
                ? 'gotowe · wróć do Map przyciskiem wstecz'
                : offline
                  ? 'zapisane na telefonie — wyśle się, gdy wróci zasięg'
                  : 'okno zaraz się zamknie')}
          </span>
        </span>
      </div>
      {!left && (
        <div className="h-1 overflow-hidden rounded-full bg-line">
          <div className="share-countdown h-full rounded-full bg-accent" />
        </div>
      )}
      <div className={cx('grid gap-1', left ? 'grid-cols-1' : 'grid-cols-[1fr_2fr]')}>
        {!left && (
          <button
            type="button"
            onClick={onUndo}
            disabled={phase === 'undoing'}
            className={buttonClass('island')}
          >
            {phase === 'undoing' ? 'cofam…' : 'cofnij'}
          </button>
        )}
        <button type="button" onClick={onOpen} className={buttonClass('island')}>
          otwórz wyjazd
        </button>
      </div>
    </div>
  )
}

function Empty({ onLeave }: { onLeave: () => void }) {
  return (
    <div className="flex flex-col gap-3 pb-1">
      <p className="px-1 text-sm text-muted">● nie ma nic do dodania</p>
      <button type="button" onClick={onLeave} className={buttonClass('island')}>
        do wyjazdów
      </button>
    </div>
  )
}
