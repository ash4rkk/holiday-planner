'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { DayGap, LatLng, LegPlan } from '@planer/core'
import type { GeoJSONSource } from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import { cx } from '@/components/ui'
import { usePooledMap } from './map-pool'
import { cssVar } from './map-style'
import { loadMapLibre } from './maplibre'
import { legFeatures, ROUTE_KINDS, ROUTE_STYLE } from './route-style'

const SOURCE = 'day'
const PADDING = { top: 40, bottom: 96, left: 40, right: 40 }

/**
 * Nieruchoma mapa dnia w tle powitania: ponumerowane miejsca kart w kolejności dnia i dojazdy
 * między nimi w kolorach pojazdów. Kadr na wszystkie miejsca, z miejscem na tekst na dole.
 * Mapa z puli (`map-pool.ts`), więc powrót na „dziś” jej nie odtwarza.
 */
export function DayMap({
  stops,
  legs,
  plans,
  className,
  padding = PADDING,
}: {
  stops: LatLng[]
  legs: DayGap[]
  plans: Record<string, LegPlan | null>
  className?: string
  /** Miejsce na pasek i tekst nad mapą: kadr omija te brzegi. */
  padding?: { top: number; bottom: number; left: number; right: number }
}) {
  const host = useRef<HTMLDivElement>(null)
  const { map, setMarkers } = usePooledMap('day', host)

  const key = JSON.stringify(stops)
  useEffect(() => {
    const m = map
    if (!m) return
    let cancelled = false
    const features = legs.flatMap((leg) => legFeatures(leg, plans[leg.id]))
    const data = { type: 'FeatureCollection' as const, features }
    const source = m.getSource(SOURCE) as GeoJSONSource | undefined
    if (source) source.setData(data)
    else {
      m.addSource(SOURCE, { type: 'geojson', data })
      for (const kind of ROUTE_KINDS) {
        const { color, dash } = ROUTE_STYLE[kind]
        m.addLayer({
          id: `${SOURCE}-${kind}`,
          type: 'line',
          source: SOURCE,
          filter: ['==', ['get', 'kind'], kind],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': cssVar(color),
            'line-width': kind === 'walk' || kind === 'plan' ? 3 : 4,
            ...(dash && { 'line-dasharray': dash }),
          },
        })
      }
    }
    void loadMapLibre().then(({ LngLatBounds, Marker }) => {
      if (cancelled) return
      setMarkers(
        stops.map((at, i) => {
          const pin = document.createElement('div')
          pin.className = 'map-pin'
          const shape = Object.assign(document.createElement('div'), {
            className: 'map-pin__shape',
          })
          shape.append(
            Object.assign(document.createElement('span'), { textContent: String(i + 1) }),
          )
          pin.append(shape)
          return new Marker({ element: pin, anchor: 'bottom' }).setLngLat([at.lng, at.lat]).addTo(m)
        }),
      )
      const first = stops[0]
      if (!first) return
      const bounds = new LngLatBounds([first.lng, first.lat], [first.lng, first.lat])
      for (const at of stops) bounds.extend([at.lng, at.lat])
      for (const f of features)
        for (const [lng, lat] of f.geometry.coordinates)
          if (Number.isFinite(lng) && Number.isFinite(lat))
            bounds.extend([lng as number, lat as number])
      // Ukryta albo jeszcze nie rozłożona mapa nie ma rozmiaru: kadr wyszedłby NaN i MapLibre rzuca.
      const { clientWidth: w, clientHeight: h } = m.getContainer()
      if (w <= padding.left + padding.right || h <= padding.top + padding.bottom) return
      try {
        m.fitBounds(bounds, { padding, maxZoom: 15, duration: 0 })
      } catch {
        m.jumpTo({ center: [first.lng, first.lat], zoom: 13 })
      }
    })
    return () => {
      cancelled = true
    }
    // `key` zamiast `stops`: nowa tablica przy każdym renderze nie przestawia mapy.
  }, [map, legs, plans, key, padding, setMarkers])

  return <div ref={host} className={cx('pointer-events-none absolute inset-0', className)} />
}
