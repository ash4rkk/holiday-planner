import { type DayGap, decodePolyline, type LegPlan, vehicleKind } from '@planer/core'

// Rodzaje linii trasy: przejazdy ciągłe w kolorze pojazdu, pieszo w kropki, brak połączenia
// przerywany. Wspólne dla mapy dnia i trasy w karcie.
export const ROUTE_KINDS = [
  'plan',
  'walk',
  'drive',
  'transit',
  'bus',
  'tram',
  'metro',
  'rail',
  'ferry',
] as const
export type RouteKind = (typeof ROUTE_KINDS)[number]
export const ROUTE_STYLE: Record<RouteKind, { color: string; label: string; dash?: number[] }> = {
  transit: { color: '--blue', label: 'komunikacja' },
  tram: { color: '--lavender', label: 'tramwaj' },
  metro: { color: '--blue', label: 'metro' },
  bus: { color: '--teal', label: 'autobus' },
  rail: { color: '--orange', label: 'pociąg' },
  // Linie tras bez kolorów stanów; prom jak metro, ale przerywany.
  ferry: { color: '--blue', label: 'prom', dash: [3, 1.5] },
  walk: { color: '--muted', label: 'pieszo', dash: [0.5, 2] },
  drive: { color: '--plum', label: 'autem' },
  plan: { color: '--subtle', label: 'brak połączenia', dash: [1.5, 2] },
}

export const lineFeature = (kind: RouteKind, coordinates: number[][]) => ({
  type: 'Feature' as const,
  properties: { kind },
  geometry: { type: 'LineString' as const, coordinates },
})

/** Linie jednego odcinka: każdy krok w swoim kolorze; bez planu prosta między punktami. */
export function legFeatures(leg: DayGap, plan: LegPlan | null | undefined) {
  if (!leg.route) return []
  if (!plan)
    return [
      lineFeature('plan', [
        [leg.route.from.lng, leg.route.from.lat],
        [leg.route.to.lng, leg.route.to.lat],
      ]),
    ]
  const steps = plan.steps.flatMap((s) =>
    (s.lines ?? []).map((l) =>
      lineFeature(s.kind === 'transit' ? vehicleKind(s) : 'walk', decodePolyline(l)),
    ),
  )
  if (steps.length) return steps
  return plan.polyline ? [lineFeature(plan.mode, decodePolyline(plan.polyline))] : []
}
