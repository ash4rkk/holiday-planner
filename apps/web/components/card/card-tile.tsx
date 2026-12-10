import {
  bookingTodo,
  CARD_TYPE_LABELS,
  type CardSnapshot,
  placeLine,
  type Sky,
  todayLocal,
} from '@planer/core'
import { Paperclip } from 'lucide-react'
import { type CSSProperties, memo, useRef, useState } from 'react'
import { AmountBadge } from '@/components/amounts'
import { cx } from '@/components/ui'
import { SkyLayer } from '@/components/weather'
import { fieldsSummary } from './card-fields'
import { OffMapMark } from './off-map-mark'
import { OpeningMark } from './opening-mark'
import { StatusMark } from './status-mark'
import { TYPE_STYLE } from './type-style'
import { VariantBadge } from './variant-badge'

const HOLD_MS = 450
const FRESH_MS = 2500

/** Dla czytnika ekranu: co znaczy animowane tło karty. */
const SKY_LABEL: Record<Sky, string> = {
  rain: 'w deszczu',
  storm: 'w czasie burzy',
  snow: 'w śniegu',
}

/** Szczelina między kafelkiem typu a tłem karty. */
const NOTCH_GAP = 4
/** Zaokrąglenie wejścia we wcięcie (tło karty łagodnie skręca). */
const NOTCH_FILLET = 5
/** Wewnętrzny róg wcięcia: promień kafelka (`rounded-inner`, 9 px) plus szczelina — łuki są współśrodkowe. */
const NOTCH_RADIUS = 9 + NOTCH_GAP
/** Wysokość wiersza tytułu (tekst bazowy, `leading` 1,5). */
const TITLE_LINE = 24
/** Lewy odstęp karty (`pl-4`). */
const PAD_LEFT = 16

/** Bok wcięcia od rogu karty: kafelek stoi równo z górną i lewą krawędzią. */
const notchEdge = (badge: number) => badge + NOTCH_GAP

/** Tytuł zaczyna się za wcięciem. */
const titleInset = (badge: number) => notchEdge(badge) + NOTCH_GAP + 2 - PAD_LEFT

const masks = new Map<string, CSSProperties>()

/**
 * Maska: cały prostokąt minus wcięcie w lewym górnym rogu (kwadrat o boku `e` z zaokrąglonym
 * wewnętrznym rogiem `r` i wejściami `f` z obu krawędzi). Kształt wycięcia to SVG w data URL.
 * Karta ma dwie warstwy: zewnętrzną (kolor ramki) i wewnętrzną 1 px mniejszą (tło), której
 * wcięcie jest o 1 px szersze — różnica to ramka, która idzie też wzdłuż wcięcia.
 */
function notchMask(e: number, r: number, f: number): CSSProperties {
  const key = `${e}/${r}/${f}`
  const cached = masks.get(key)
  if (cached) return cached
  const s = e + f
  const d = `M0 0H${s}A${f} ${f} 0 0 0 ${e} ${f}V${e - r}A${r} ${r} 0 0 1 ${e - r} ${e}H${f}A${f} ${f} 0 0 0 0 ${s}Z`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><path d="${d}"/></svg>`
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
  const mask: CSSProperties = {
    maskImage: `${url}, linear-gradient(#000 0 0)`,
    maskSize: `${s}px ${s}px, 100% 100%`,
    maskPosition: '0 0',
    maskRepeat: 'no-repeat',
    maskComposite: 'exclude',
  }
  masks.set(key, mask)
  return mask
}

/** Zewnętrzna warstwa (ramka). */
const ringMask = (badge: number) => notchMask(notchEdge(badge), NOTCH_RADIUS, NOTCH_FILLET)
/** Wewnętrzna warstwa (tło), przesunięta o 1 px: wcięcie powiększone o grubość ramki. */
const fillMask = (badge: number) => notchMask(notchEdge(badge), NOTCH_RADIUS + 1, NOTCH_FILLET - 1)

/**
 * Kafelek karty. `memo` z porównaniem bez funkcji: rodzic tworzy `onOpen`/`onHold` przy każdym
 * renderze, a znaczenie mają tylko dane karty — dzięki współdzielonym migawkom pisanie w jednej
 * karcie przerysowuje tylko jej kafelek.
 */
export const CardTile = memo(
  CardTileView,
  (a, b) =>
    a.card === b.card &&
    a.files === b.files &&
    a.variants === b.variants &&
    a.stayUntil === b.stayUntil &&
    a.sky === b.sky &&
    a.inDay === b.inDay &&
    Boolean(a.onHold) === Boolean(b.onHold),
)

function CardTileView({
  card,
  files = 0,
  variants = 0,
  stayUntil,
  inDay = false,
  sky,
  onOpen,
  onHold,
}: {
  card: CardSnapshot
  /** Liczba załączników karty. */
  files?: number
  /** Liczba wariantów tej karty. */
  variants?: number
  /** Karta bez czasu trwania: do kiedy można zostać. */
  stayUntil?: string
  /** Deszcz albo burza w godzinach karty: animacja w tle. */
  sky?: Sky
  /** Karta na osi dnia: godzina i czas stoją w kolumnie obok, ikona jest mniejsza. */
  inDay?: boolean
  onOpen: () => void
  /** Przytrzymanie karty (przeniesienie na inny dzień). */
  onHold?: () => void
}) {
  // Świeżo dodana karta wskakuje na miejsce; reszta listy się nie rusza.
  const [fresh] = useState(() => Date.now() - Date.parse(card.createdAt) < FRESH_MS)
  const hold = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const held = useRef(false)
  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current.timer)
    hold.current = null
  }
  const style = TYPE_STYLE[card.type]
  const Icon = style.icon
  const badge = inDay ? 28 : 32
  const summary = fieldsSummary(inDay ? { ...card, time: undefined, durationMin: undefined } : card)

  return (
    <button
      type="button"
      onClick={() => {
        if (held.current) held.current = false
        else onOpen()
      }}
      onPointerDown={(e) => {
        if (!onHold) return
        const timer = setTimeout(() => {
          held.current = true
          navigator.vibrate?.(10)
          onHold()
        }, HOLD_MS)
        hold.current = { x: e.clientX, y: e.clientY, timer }
      }}
      onPointerMove={(e) => {
        const h = hold.current
        if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) cancelHold()
      }}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(e) => onHold && e.preventDefault()}
      className={cx(
        'press-soft group relative isolate flex w-full pr-3 pb-3 pl-4 text-left select-none',
        fresh && 'pop-in',
        card.skipped && 'opacity-50',
      )}
    >
      {/* Tło karty z wcięciem w lewym górnym rogu; w nim kafelek typu. Zewnętrzna warstwa to
          ramka (widać ją po najechaniu i przy szkicu AI), wewnętrzna — tło ze sceną pogody, więc
          maska przycina też deszcz i śnieg. */}
      <span
        className={cx(
          'absolute inset-0 -z-10 rounded-island transition-colors',
          card.aiDraft ? 'bg-accent' : 'group-hover:bg-sel',
        )}
        style={ringMask(badge)}
        aria-hidden="true"
      >
        <span
          className="absolute inset-px isolate overflow-hidden rounded-[11px] bg-panel shadow-[inset_0_1px_0_var(--edge)]"
          style={fillMask(badge)}
        >
          <SkyLayer sky={sky} />
          {/* Winieta w prawym górnym rogu: kwota i znaczniki czytelne na tle pogody. */}
          {sky && (
            <span
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_80%_at_100%_0%,var(--panel)_25%,transparent_100%)]"
              aria-hidden="true"
            />
          )}
        </span>
      </span>
      {sky && <span className="sr-only">{SKY_LABEL[sky]}</span>}
      <span
        className={cx(
          'absolute top-0 left-0 flex items-center justify-center rounded-inner',
          inDay ? 'size-7' : 'size-8',
          style.solid,
        )}
        title={CARD_TYPE_LABELS[card.type]}
      >
        <Icon className="size-4" aria-hidden="true" />
        <span className="sr-only">{CARD_TYPE_LABELS[card.type]}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* Tytuł na wysokości kafelka, pod nim miejsce z tym samym wcięciem; opis zaczyna się
            pod wcięciem, przy lewej krawędzi. */}
        <span
          className="flex min-w-0 flex-col gap-0.5"
          // Bez miejsca pod tytułem opis i tak zaczyna się poniżej wcięcia, z tym samym odstępem.
          style={{ paddingLeft: titleInset(badge), minHeight: notchEdge(badge) + NOTCH_GAP }}
        >
          <span
            className="flex items-center gap-2"
            style={{ paddingTop: (badge - TITLE_LINE) / 2 }}
          >
            <span
              className={cx(
                'truncate font-bold',
                !card.title && 'font-normal text-subtle',
                card.skipped && 'line-through',
              )}
            >
              {card.title || 'bez tytułu'}
            </span>
            {card.skipped && <span className="shrink-0 text-xs text-subtle">pominięta</span>}
            <span className="ml-auto flex shrink-0 items-center gap-2 self-center">
              {variants > 0 && <VariantBadge card={card} count={variants} />}
              <AmountBadge
                amounts={card.amounts ?? []}
                date={card.date}
                plain
                className="justify-items-end"
              />
              {card.status && <StatusMark status={card.status} inline />}
              <OpeningMark card={card} />
              <OffMapMark card={card} />
            </span>
            {card.pinned && (
              <span className="text-accent" title="przypięta">
                ⌖
              </span>
            )}
          </span>
          <CardMetaLine card={card} summary={summary} files={files} />
          {stayUntil && <span className="text-xs text-muted">możesz zostać do {stayUntil}</span>}
        </span>
        {card.preview && (
          <span className="mt-1 line-clamp-2 text-sm text-muted">{card.preview}</span>
        )}
      </span>
    </button>
  )
}

/** Wiersz metadanych: godzina i czas, miejsce, domena linku, liczba plików. */
export function CardMetaLine({
  card,
  summary,
  files,
}: {
  card: CardSnapshot
  summary?: string
  files: number
}) {
  const domain = card.linkPreview?.url && hostOf(card.linkPreview.url)
  // Termin biletu widać od razu w wierszu; sam link jest w karcie, bo tu dotknięcie ją otwiera.
  const booking = bookingTodo(card, todayLocal())
  const parts = [
    summary,
    placeLine(card) && `⌖ ${placeLine(card)}`,
    booking?.label.startsWith('bilety') && booking.label,
    domain && `↗ ${domain}`,
  ].filter(Boolean)
  if (!parts.length && !files) return null
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-subtle">
      <span className="truncate">{parts.join(' · ')}</span>
      {files > 0 && (
        <span
          className="flex shrink-0 items-center gap-0.5 text-accent not-italic"
          title={`załączniki: ${files}`}
        >
          <Paperclip className="size-3" aria-hidden="true" />
          {files}
        </span>
      )}
    </span>
  )
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return undefined
  }
}
