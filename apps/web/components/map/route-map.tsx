'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import { type DayGap, type LatLng, type LegPlan, navigationUrl } from '@planer/core'
import type { GeoJSONSource } from 'maplibre-gl'
import { type ReactNode, useEffect, useRef } from 'react'
import { cx } from '@/components/ui'
import { usePooledMap } from './map-pool'
import { cssVar } from './map-style'
import { loadMapLibre } from './maplibre'
import { legFeatures, ROUTE_KINDS, ROUTE_STYLE } from './route-style'

const SOURCE = 'leg'

/**
 * Nieruchoma mapa miejsca karty z dojściem z poprzedniego miejsca dnia: linie kroków w kolorach
 * pojazdów, kropka startu i pinezka celu. Bez odcinka — sama pinezka. Dotknięcie otwiera nawigację.
 */
export function RouteMap({
  to,
  leg,
  plan,
  className,
  children,
}: {
  to: LatLng
  leg?: DayGap
  plan?: LegPlan | null
  className?: string
  children?: ReactNode
}) {
  const host = useRef<HTMLDivElement>(null)
  // Mapa z puli (`map-pool.ts`): ta sama przy przełączaniu kart i po powrocie do widoku.
  const { map, setMarkers } = usePooledMap('route', host)

  // Pinezka celu, kropka startu i linie odcinka; kadr na całą trasę (bez odcinka — na pinezkę).
  useEffect(() => {
    const m = map
    if (!m) return
    let cancelled = false
    const features = leg ? legFeatures(leg, plan) : []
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
    const from = leg?.route?.from
    void loadMapLibre().then(({ LngLatBounds, Marker }) => {
      if (cancelled) return
      const pin = document.createElement('div')
      pin.className = 'map-pin'
      pin.append(Object.assign(document.createElement('div'), { className: 'map-pin__shape' }))
      const markers = [
        new Marker({ element: pin, anchor: 'bottom' }).setLngLat([to.lng, to.lat]).addTo(m),
      ]
      if (from) {
        const dot = Object.assign(document.createElement('div'), { className: 'map-start' })
        markers.push(new Marker({ element: dot }).setLngLat([from.lng, from.lat]).addTo(m))
      }
      setMarkers(markers)
      if (!from) {
        m.jumpTo({
          center: [to.lng, to.lat],
          zoom: 15,
          // Pinezka w widocznej części, pod paskiem z tytułem.
          padding: { top: 48, bottom: 72, left: 0, right: 0 },
        })
        return
      }
      const bounds = new LngLatBounds([to.lng, to.lat], [to.lng, to.lat]).extend([
        from.lng,
        from.lat,
      ])
      for (const f of features)
        for (const [lng, lat] of f.geometry.coordinates)
          if (Number.isFinite(lng) && Number.isFinite(lat))
            bounds.extend([lng as number, lat as number])
      const padding = { top: 72, bottom: 96, left: 48, right: 48 }
      // Ukryta albo jeszcze nie rozłożona mapa nie ma rozmiaru: kadr wyszedłby NaN i MapLibre rzuca.
      const { clientWidth: w, clientHeight: h } = m.getContainer()
      if (w <= padding.left + padding.right || h <= padding.top + padding.bottom) {
        m.jumpTo({ center: [to.lng, to.lat], zoom: 14 })
        return
      }
      try {
        m.fitBounds(bounds, { padding, maxZoom: 16, duration: 0 })
      } catch {
        m.jumpTo({ center: [to.lng, to.lat], zoom: 14 })
      }
    })
    return () => {
      cancelled = true
    }
  }, [map, leg, plan, to.lat, to.lng, setMarkers])

  return (
    <a
      href={navigationUrl(to)}
      target="_blank"
      rel="noreferrer"
      aria-label="nawiguj do tego miejsca"
      className={cx(
        // Rozmiar, zaokrąglenie i obramowanie daje miejsce użycia (cx nie scala klas).
        'relative block overflow-hidden bg-raised',
        className,
      )}
    >
      <div ref={host} className="pointer-events-none absolute inset-0" />
      {children}
    </a>
  )
}
