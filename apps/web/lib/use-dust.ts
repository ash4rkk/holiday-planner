'use client'

import { useSyncExternalStore } from 'react'

// Ustawienie „pył w tle” na tym urządzeniu (localStorage); domyślnie włączone.
const KEY = 'planer:dust'
const EVENT = 'planer:dust'

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

const read = () => localStorage.getItem(KEY) !== 'off'

export function useDust(): boolean {
  return useSyncExternalStore(subscribe, read, () => false)
}

export function setDust(on: boolean) {
  localStorage.setItem(KEY, on ? 'on' : 'off')
  window.dispatchEvent(new Event(EVENT))
}
