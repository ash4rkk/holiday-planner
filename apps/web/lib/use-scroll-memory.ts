'use client'

import { useEffect } from 'react'
import { readPosition, savePosition } from '@/lib/view-position'

// Przewinięcie strony wraca po powrocie na nią. Strony przewijają okno (layout `(app)` nie ma
// własnego kontenera), więc pamiętamy `scrollY` pod kluczem widoku. Ukryty widok w `<Activity>`
// pamięta to sam, ale czwarty widok go wypycha, a odświeżenie strony zabiera wszystko.

const SAVE_MS = 150
/** Treść dochodzi po wczytaniu kart z dokumentu — przywracamy, aż strona będzie dość długa. */
const TRIES = 12

export function useScrollMemory(key: string) {
  useEffect(() => {
    const saved = readPosition<number>(key) ?? 0
    let frame = 0
    let tries = 0
    if (saved > 0) {
      const restore = () => {
        tries += 1
        const room = document.documentElement.scrollHeight - window.innerHeight
        window.scrollTo({ top: Math.min(saved, Math.max(room, 0)), behavior: 'auto' })
        if (room < saved && tries < TRIES) frame = requestAnimationFrame(restore)
      }
      frame = requestAnimationFrame(restore)
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    const onScroll = () => {
      clearTimeout(timer)
      timer = setTimeout(() => savePosition(key, window.scrollY), SAVE_MS)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      window.removeEventListener('scroll', onScroll)
      // Zwinięcie efektów = schowanie widoku albo wyjście z niego.
      savePosition(key, window.scrollY)
    }
  }, [key])
}
