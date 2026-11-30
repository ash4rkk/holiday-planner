'use client'

import { todayLocal } from '@planer/core'

// Gdzie kto był: widok Tablicy i przewinięcie stron. Przy `cacheComponents` ostatnie trzy widoki
// siedzą ukryte w `<Activity>` i pamiętają się same, ale czwarty je wypycha — a po odświeżeniu
// strony nie zostaje nic. Dlatego położenie odkładamy obok, z dniem zapisu: w trakcie dnia wracamy
// tam, gdzie byliśmy, a po przerwie widok woli zacząć od dzisiejszego dnia.

type Stored<T> = { day: string; value: T }

const isStored = <T>(raw: unknown): raw is Stored<T> =>
  typeof raw === 'object' && raw !== null && 'day' in raw && 'value' in raw

export function savePosition<T>(key: string, value: T, today = todayLocal()): void {
  try {
    localStorage.setItem(key, JSON.stringify({ day: today, value } satisfies Stored<T>))
  } catch {}
}

/**
 * Zapisane położenie albo `undefined`. `sameDay` oddaje je tylko wtedy, gdy zapis jest z dzisiaj
 * (Tablica: po przerwie lepiej pokazać dzisiejszy dzień niż miniony). Starszy format bez dnia
 * (sam `{x, y, zoom}` z poprzednich wersji) czytamy jak zapis z dzisiaj — raz, i tyle.
 */
export function readPosition<T>(
  key: string,
  options: { sameDay?: boolean } = {},
  today = todayLocal(),
): T | undefined {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as unknown
    if (!isStored<T>(parsed)) return parsed as T
    if (options.sameDay && parsed.day !== today) return undefined
    return parsed.value
  } catch {
    return undefined
  }
}

export const viewportKey = (tripId: string) => `planer-viewport-${tripId}`
export const scrollKey = (tripId: string, view: string) => `planer-scroll-${tripId}-${view}`
