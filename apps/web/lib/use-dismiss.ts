'use client'

import { type RefObject, useEffect, useRef } from 'react'

/**
 * Zamykanie okienek i menu jednym sposobem: Esc zawsze, a z `ref` także dotknięcie poza nim.
 * Dotknięcie liczy się na `pointerdown`, więc puszczenie palca, które menu otworzyło, go nie zamyka.
 * Warstwy otwarte z wnętrza okienka, ale narysowane w portalu (podgląd pliku, okno potwierdzenia),
 * mają `data-dismiss-keep` — dotknięcie w nich nie jest „obok”.
 * `capture`: Esc łapany przed innymi (faza przechwytywania na `window`) i niepuszczany dalej —
 * warstwa nad innym okienkiem (podgląd nad czatem) zamyka wtedy tylko siebie.
 */
export function useDismiss(
  active: boolean,
  onClose: () => void,
  ref?: RefObject<HTMLElement | null>,
  { capture = false }: { capture?: boolean } = {},
) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!active) return
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close.current()
    }
    const outside = (e: PointerEvent) => {
      const target = e.target as Element
      if (target.closest?.('[data-dismiss-keep]')) return
      if (ref?.current && !ref.current.contains(target)) close.current()
    }
    const keys = capture ? window : document
    keys.addEventListener('keydown', escape as EventListener, capture)
    if (ref) document.addEventListener('pointerdown', outside)
    return () => {
      keys.removeEventListener('keydown', escape as EventListener, capture)
      document.removeEventListener('pointerdown', outside)
    }
  }, [active, ref, capture])
}
