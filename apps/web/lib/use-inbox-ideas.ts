'use client'

import { CARD_TYPES } from '@planer/core'
import type { InboxItem } from '@planer/core/db'
import { useEffect } from 'react'
import type * as Y from 'yjs'
import { createPlaceCard } from '@/lib/place-card'

const EVERY_MS = 60_000

/**
 * Udostępnione miejsca („Udostępnij → Planer”) trafiają prosto do pomysłów: otwarty wyjazd odbiera je
 * z serwera (przy wejściu, po powrocie do aplikacji i co minutę) i tworzy karty bez dnia.
 */
export function useInboxIdeas(tripId: string, doc: Y.Doc, ready: boolean) {
  useEffect(() => {
    if (!ready) return
    let busy = false
    const claim = async () => {
      if (busy || !navigator.onLine || document.visibilityState !== 'visible') return
      busy = true
      try {
        const url = `/api/inbox/claim?tripId=${tripId}`
        const res = await fetch(url)
        if (!res.ok) return
        const items = (await res.json()) as InboxItem[]
        if (!items.length) return
        const cards = doc.getMap('cards')
        for (const item of items) {
          // Karta już jest (drugi telefon, wcześniejsze niepotwierdzone pobranie, także w koszu).
          const id = `inbox-${item.id}`
          const type = CARD_TYPES.find((t) => t === item.cardType)
          if (!cards.has(id)) createPlaceCard(doc, item, { id, ...(type && { type }) })
        }
        // Karty są już w dokumencie (IndexedDB) — teraz można zdjąć miejsca ze skrzynki.
        await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ids: items.map((i) => i.id) }),
        })
      } catch {
        // brak sieci — spróbujemy przy następnej okazji
      } finally {
        busy = false
      }
    }
    void claim()
    const timer = setInterval(() => void claim(), EVERY_MS)
    const onVisible = () => void claim()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [tripId, doc, ready])
}
