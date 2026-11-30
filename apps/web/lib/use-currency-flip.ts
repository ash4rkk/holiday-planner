'use client'

import { useSyncExternalStore } from 'react'

// Kwoty w obcej walucie pokazują się raz w walucie, raz w złotych. Jeden zegar dla całej aplikacji:
// inaczej każda karta przełączałaby się w swoim rytmie i lista by migała. Zegar chodzi tylko wtedy,
// gdy jakaś kwota jest na ekranie, i staje, gdy karta przeglądarki zejdzie w tło.

const FLIP_MS = 4500

let pln = false
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

const tick = () => {
  pln = !pln
  for (const l of listeners) l()
}

function start() {
  if (timer || typeof document === 'undefined' || document.hidden) return
  timer = setInterval(tick, FLIP_MS)
}

function stop() {
  if (!timer) return
  clearInterval(timer)
  timer = undefined
}

/** Po powrocie do karty przeglądarki zaczynamy od waluty — tak samo jak przy wejściu. */
function onVisibility() {
  if (document.hidden) {
    stop()
    return
  }
  if (!listeners.size) return
  if (pln) tick()
  start()
}

const store = {
  subscribe(cb: () => void) {
    if (!listeners.size) {
      document.addEventListener('visibilitychange', onVisibility)
      start()
    }
    listeners.add(cb)
    return () => {
      listeners.delete(cb)
      if (listeners.size) return
      document.removeEventListener('visibilitychange', onVisibility)
      stop()
      pln = false
    }
  },
  get: () => pln,
}

/** Czy teraz pokazujemy złote (true) czy walutę karty (false). Wspólne dla wszystkich kwot. */
export function useCurrencyFlip(): boolean {
  return useSyncExternalStore(store.subscribe, store.get, () => false)
}
