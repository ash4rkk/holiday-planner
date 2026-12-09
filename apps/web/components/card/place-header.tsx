'use client'

import {
  type CardSnapshot,
  hasCoords,
  navigationUrl,
  placeUrl,
  TRAVEL_MODE_LABELS,
} from '@planer/core'
import { Map as MapIcon, Navigation, Ticket } from 'lucide-react'
import type { ReactNode } from 'react'
import { RouteMap } from '@/components/map/route-map'
import { useDayPlans } from '@/lib/use-day-plans'
import { useCards } from '@/lib/yjs/trip-doc'

/**
 * Nagłówek karty z miejscem: mapa z dojściem z poprzedniej karty dnia (albo z noclegu), pod nią
 * nawigacja, Mapy Google i kasa biletów. Pomysł, wariant i karta bez godziny mają samą pinezkę.
 */
export function PlaceHeader({ card, facts }: { card: CardSnapshot; facts?: ReactNode }) {
  const cards = useCards()
  // Wariant nie ma własnego dnia: plan liczy tylko kartę główną.
  const date = card.variantOf === undefined ? (card.date ?? null) : null
  const { legs, plans } = useDayPlans(date)
  if (!hasCoords(card)) return null
  const to = { lat: card.location.lat, lng: card.location.lng }
  const leg = legs.find((l) => l.to === card.id && (l.route || l.far))
  const plan = leg ? plans[leg.id] : undefined
  const fromCard = leg?.from ? cards.find((c) => c.id === leg.from) : undefined
  const from =
    leg?.kind === 'start'
      ? 'z noclegu'
      : fromCard
        ? // Nazw miejsc nie odmieniamy, więc „z:” zamiast „z Wyspy”.
          `z: ${fromCard.location?.name || fromCard.title || 'poprzedniej karty'}`
        : undefined
  const caption = !leg
    ? undefined
    : leg.far && !leg.route
      ? `${from} · za daleko na dojazd — dodaj kartę transportu`
      : plan === null
        ? `${from} · nie znaleziono trasy`
        : plan
          ? `${from} · ${plan.estimate ? 'ok. ' : ''}${plan.minutes} min ${TRAVEL_MODE_LABELS[plan.mode]}`
          : from
  const ticketUrl = card.booking?.required ? card.booking.url : undefined
  const ticketHost = ticketUrl ? new URL(ticketUrl).host.replace(/^www\./, '') : undefined

  return (
    // Do krawędzi arkusza (lista ma px-1), pod paskiem z tytułem; przyciski leżą na mapie.
    <section className="relative -mx-1" aria-label="miejsce na mapie">
      <RouteMap
        to={to}
        leg={leg?.route ? leg : undefined}
        plan={plan}
        className="h-64 rounded-t-island"
      />
      {/* Winieta od dołu: na niej wiersz z dniem i godziną (podgląd) i podpis trasy. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-linear-to-t from-bg via-bg/70 to-transparent"
      />
      <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-9.5rem)] flex-col items-start gap-1">
        {caption && (
          <span className="island flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-2xs shadow-float">
            <span className="min-w-0 truncate">{caption}</span>
            {/* Atrybucja wyników Google, jak przy odcinkach na Liście. */}
            {plan?.mode === 'transit' && (
              <span className="shrink-0 font-sans text-attrib not-italic">Google Maps</span>
            )}
          </span>
        )}
        {facts}
      </div>
      <div className="absolute right-2 bottom-2 flex gap-1">
        {ticketUrl && (
          <a
            href={ticketUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={`bilety na ${ticketHost}`}
            title={`bilety na ${ticketHost}`}
            className="press island flex size-11 items-center justify-center rounded-full text-amber shadow-float"
          >
            <Ticket className="size-5" aria-hidden="true" />
          </a>
        )}
        <a
          href={placeUrl(card.location)}
          target="_blank"
          rel="noreferrer"
          aria-label="otwórz w Mapach Google"
          title="otwórz w Mapach Google"
          className="press island flex size-11 items-center justify-center rounded-full text-muted shadow-float"
        >
          <MapIcon className="size-5" aria-hidden="true" />
        </a>
        <a
          href={navigationUrl(to)}
          target="_blank"
          rel="noreferrer"
          aria-label="nawiguj"
          title="nawiguj"
          className="press flex size-11 items-center justify-center rounded-full bg-accent text-on-accent shadow-float"
        >
          {/* Strzałka ma ciężar w prawym górnym rogu: przesunięcie na oko do środka koła. */}
          <Navigation className="size-5 -translate-x-[1.5px] translate-y-px" aria-hidden="true" />
        </a>
      </div>
    </section>
  )
}
