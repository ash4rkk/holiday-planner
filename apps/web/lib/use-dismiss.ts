'use client'

import { type RefObject, useEffect, useRef } from 'react'

/**
 * Zamykanie okienek i menu jednym sposobem: Esc zawsze, a z `ref` także dotknięcie poza nim.
 * Dotknięcie liczy się na `pointerdown`, więc puszczenie palca, które menu otworzyło, go nie zamyka.
 * Warstwy otwarte z wnętrza okienka, ale narysowane w portalu (podgląd pliku, okno potwierdzenia),
 * mają `data-dismiss-keep` — dotknięcie w nich nie jest „obok”.
 */
export function useDismiss(
  active: boolean,
  onClose: () => void,
  ref?: RefObject<HTMLElement | null>,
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
    document.addEventListener('keydown', escape)
    if (ref) document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
    }
  }, [active, ref])
}
