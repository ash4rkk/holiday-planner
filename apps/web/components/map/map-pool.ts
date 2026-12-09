'use client'

import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { themeMap, useMapStyle } from './map-style'
import { loadMapLibre } from './maplibre'

/**
 * Małe nieruchome mapy (powitanie na „dziś”, nagłówek karty) poza cyklem życia widoku: router trzyma
 * ukryte widoki w `<Activity>` i zwija ich efekty, więc bez tego każdy powrót tworzyłby nowy kontekst
 * WebGL i od nowa ładował styl i kafelki (chwila pustej mapy). Jedna mapa na klucz; schowana czeka
 * odpięta od strony, następny widok z tym kluczem ją przypina. Wielka Mapa ma osobny `map-cache.ts`.
 */
type Pooled = {
  element: HTMLDivElement
  map: MapLibreMap
  style: string | object
  /** Znaczniki ostatniego widoku: następny użytkownik mapy je zdejmuje (`setMarkers`). */
  markers: Marker[]
}

const pool = new Map<string, Pooled>()

function take(key: string, style: string | object): Pooled | null {
  const found = pool.get(key)
  pool.delete(key)
  // Inny motyw (jasny/ciemny) to inny styl: szybciej nowa mapa niż przeładowanie warstw.
  if (found && found.style !== style) {
    found.map.remove()
    return null
  }
  return found ?? null
}

function keep(key: string, entry: Pooled) {
  const old = pool.get(key)
  if (old && old !== entry) old.map.remove()
  entry.element.remove()
  pool.set(key, entry)
}

/**
 * Mapa z puli przypięta do `host` (element o rozmiarze mapy). Zwraca ją dopiero po wczytaniu stylu,
 * razem z `setMarkers`, które podmienia znaczniki (także te zostawione przez poprzedni widok).
 */
export function usePooledMap(key: string, host: RefObject<HTMLDivElement | null>) {
  const style = useMapStyle()
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const entry = useRef<Pooled | null>(null)

  useEffect(() => {
    let cancelled = false
    let mine: Pooled | null = null
    const attach = (e: Pooled) => {
      mine = e
      entry.current = e
      host.current?.append(e.element)
      // Odpięta mapa mogła zmienić rozmiar kontenera (inny widok, obrót ekranu).
      e.map.resize()
      if (e.map.isStyleLoaded()) setMap(e.map)
      else e.map.once('load', () => !cancelled && setMap(e.map))
    }
    const reused = take(key, style)
    if (reused) attach(reused)
    else
      void loadMapLibre().then(({ Map }) => {
        if (cancelled || !host.current) return
        const element = document.createElement('div')
        element.style.width = '100%'
        element.style.height = '100%'
        host.current.append(element)
        const m = new Map({
          container: element,
          style,
          center: [21, 52],
          zoom: 4,
          interactive: false,
          attributionControl: false,
        })
        themeMap(m, { quiet: true })
        attach({ element, map: m, style, markers: [] })
      })
    return () => {
      cancelled = true
      setMap(null)
      entry.current = null
      if (mine) keep(key, mine)
    }
  }, [key, style, host])

  const setMarkers = useCallback((markers: Marker[]) => {
    const e = entry.current
    if (!e) return
    for (const m of e.markers) m.remove()
    e.markers = markers
  }, [])
  return { map, setMarkers }
}
