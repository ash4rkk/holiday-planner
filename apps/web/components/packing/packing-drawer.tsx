'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Drawer } from '@/components/drawer'
import { useHideWhenInactive } from '@/lib/use-hide-when-inactive'
import { closePacking, usePackingOpen } from '@/lib/use-packing-drawer'
import { PackingList } from './packing-list'

/**
 * Lista pakowania nad każdym widokiem wyjazdu (`?packing`): na telefonie arkusz z dołu, na
 * szerokim ekranie panel z prawej. Zamknięcie zostawia widok, z którego ją otwarto.
 */
export function PackingDrawer({ people }: { people: string[] }) {
  const open = usePackingOpen()
  const ref = useRef<HTMLDivElement>(null)
  // Wyjazd w ukrytym widoku (<Activity>) nie może zostawić drawera na wierzchu.
  useHideWhenInactive(ref)
  // Portal do body: wrapper widoku tworzy kontekst warstw, w którym drawer przegrywa z dolnym menu.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return createPortal(
    <div ref={ref}>
      {open && (
        <Drawer title="lista pakowania" onClose={closePacking}>
          <PackingList people={people} />
        </Drawer>
      )}
    </div>,
    document.body,
  )
}
