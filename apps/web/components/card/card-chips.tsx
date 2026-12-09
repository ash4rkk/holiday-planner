'use client'

import {
  CARD_STATUS_LABELS,
  type CardSnapshot,
  formatShortDate,
  openingProblem,
  openingStale,
  openingSummary,
  spansOn,
} from '@planer/core'
import { CalendarCheck, Clock3, Paperclip } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { askChat } from '@/components/ai/chat-panel'
import { CardAttachments } from '@/components/attachments/card-attachments'
import { cx } from '@/components/ui'
import { useDismiss } from '@/lib/use-dismiss'
import { useAttachments } from '@/lib/yjs/trip-doc'

/** Pliki odmieniane po polsku: 1 plik, 2–4 pliki, 5 plików (12–14 plików). */
const filesLabel = (n: number) =>
  n === 1
    ? '1 plik'
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
      ? `${n} pliki`
      : `${n} plików`

/**
 * Chipy pod treścią karty: godziny otwarcia i pliki. Pusty chip to akcja (sprawdź w sieci, wybór
 * pliku), pełny pokazuje wynik, a dotknięcie rozwija pod rzędem szczegóły.
 */
export function CardChips({
  card,
  onStatus,
}: {
  card: CardSnapshot
  /** Wybór w chipie rezerwacji: „do rezerwacji”, „zarezerwowane” albo bez statusu. */
  onStatus: (status: 'missing' | 'booked' | undefined) => void
}) {
  const files = useAttachments().filter((a) => a.cardId === card.id)
  const [open, setOpen] = useState<'opening' | 'files' | null>(null)
  // Pusty chip plików od razu otwiera wybór pliku (w rozwiniętym panelu, który pokaże postęp).
  const [pick, setPick] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useDismiss(open !== null, () => setOpen(null), box)
  const toggle = (what: 'opening' | 'files') => setOpen((v) => (v === what ? null : what))

  const bookBy = card.status === 'missing' && card.booking?.required ? card.booking.by : undefined
  const place = card.location?.name ?? card.title
  const check = () => askChat(`sprawdź godziny otwarcia: ${place}`)
  const opening = card.opening
  const wantsOpening = card.type === 'sight' || card.type === 'food'
  const problem = opening ? openingProblem(card) : undefined
  const stale = opening ? openingStale(opening) : false
  const spans = opening && card.date ? spansOn(opening, card.date) : undefined
  const hours = spans
    ? spans.length
      ? spans.map((s) => `${s.from}–${s.to}`).join(', ')
      : 'zamknięte'
    : 'godziny otwarcia'

  return (
    <div ref={box} className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-1">
        {opening ? (
          <Chip
            icon={<Clock3 className="size-3.5" aria-hidden="true" />}
            pressed={open === 'opening'}
            onClick={() => toggle('opening')}
            tone={problem || stale ? 'amber' : undefined}
          >
            {/* Kolizja z godziną karty ważniejsza niż same godziny. */}
            {problem ? problem.label : hours}
            {stale && !problem && ' · stare'}
          </Chip>
        ) : (
          wantsOpening && (
            <Chip icon={<Clock3 className="size-3.5" aria-hidden="true" />} dashed onClick={check}>
              sprawdź godziny otwarcia
            </Chip>
          )
        )}
        <Chip
          icon={<CalendarCheck className="size-3.5" aria-hidden="true" />}
          dashed={!card.status}
          tone={
            card.status === 'missing' ? 'amber' : card.status === 'booked' ? 'green' : undefined
          }
          // Każde dotknięcie: bez statusu → do rezerwacji → zarezerwowane → bez statusu.
          onClick={() =>
            onStatus(!card.status ? 'missing' : card.status === 'missing' ? 'booked' : undefined)
          }
        >
          {card.status ? CARD_STATUS_LABELS[card.status] : 'rezerwacja'}
          {bookBy && ` do ${formatShortDate(bookBy)}`}
        </Chip>
        <Chip
          icon={<Paperclip className="size-3.5" aria-hidden="true" />}
          dashed={!files.length}
          pressed={open === 'files'}
          onClick={() => {
            setPick(!files.length)
            toggle('files')
          }}
        >
          {files.length ? filesLabel(files.length) : 'plik'}
        </Chip>
      </div>

      {open === 'opening' && opening && (
        <div className="island fade-in flex flex-col gap-1 p-3">
          <p className="text-sm">{openingSummary(opening)}</p>
          {opening.note && <p className="text-xs text-muted">{opening.note}</p>}
          {problem && spans && (
            <p className="text-xs text-amber">
              ● {problem.label}
              {spans.length > 0 && ` (otwarte ${hours})`}
            </p>
          )}
          {stale && (
            <button
              type="button"
              onClick={check}
              className="press self-start rounded-small border border-amber px-2 py-1 text-xs font-bold text-amber"
            >
              sprawdzone dawno — sprawdź ponownie ›
            </button>
          )}
          <p className="flex items-center gap-2 text-2xs text-subtle">
            sprawdzone {formatShortDate(opening.checkedAt.slice(0, 10))}
            {opening.source && (
              <a
                href={opening.source}
                target="_blank"
                rel="noreferrer"
                className="text-accent underline"
              >
                strona ›
              </a>
            )}
          </p>
        </div>
      )}
      {open === 'files' && (
        <div className="island fade-in overflow-hidden">
          <CardAttachments cardId={card.id} autoPick={pick} />
        </div>
      )}
    </div>
  )
}

function Chip({
  icon,
  pressed,
  dashed,
  tone,
  onClick,
  children,
}: {
  icon: ReactNode
  pressed?: boolean
  dashed?: boolean
  tone?: 'amber' | 'green'
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-expanded={pressed}
      onClick={onClick}
      className={cx(
        'press hit flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs transition-colors',
        pressed
          ? 'border-accent bg-active text-accent'
          : dashed
            ? 'border-dashed border-line text-muted hover:text-accent'
            : tone === 'amber'
              ? 'border-amber text-amber'
              : tone === 'green'
                ? 'border-green text-green'
                : 'border-line bg-panel',
      )}
    >
      {icon}
      {children}
    </button>
  )
}
