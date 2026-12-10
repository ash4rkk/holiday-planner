'use client'

import { useEffect, useRef } from 'react'
import { DustScene, type Rgb } from '@/lib/dust-scene'
import { documentIsDark } from '@/lib/themes'
import { useDust } from '@/lib/use-dust'

/** Kanały #rrggbb tokenu motywu. */
function token(name: string): Rgb {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim().slice(1)
  const n = Number.parseInt(hex, 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [200, 160, 150]
}

/** Kolor drobinek z motywu: akcent rozjaśniony tekstem na ciemnym tle, sam akcent na jasnym. */
function dustColor(): { color: Rgb; alpha: number } {
  const accent = token('--accent')
  if (!documentIsDark()) return { color: accent, alpha: 0.28 }
  const text = token('--text')
  const color = accent.map((c, i) => c + ((text[i] as number) - c) * 0.45) as Rgb
  return { color, alpha: 0.42 }
}

/** Najwyżej tyle klatek na sekundę: ruch jest wolny, a bateria ważniejsza. */
const FPS = 30

/**
 * Tło „pył w świetle” pod treścią ekranów za logowaniem (nad tłem `.app::before`). Wyłącznik
 * w ustawieniach motywu; przy „ogranicz ruch” jedna nieruchoma klatka; w ukrytej karcie stoi.
 */
export function DustBackground() {
  const on = useDust()
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!on || !canvas || !ctx) return
    const { color, alpha } = dustColor()
    const scene = new DustScene(color, alpha)
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const fit = () => {
      const w = window.innerWidth
      const h = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      scene.resize(w, h)
      scene.draw(ctx)
    }
    fit()
    window.addEventListener('resize', fit)

    // Zmiana motywu: nowe kolory bez przerywania ruchu.
    const theme = new MutationObserver(() => {
      const next = dustColor()
      scene.setColor(next.color, next.alpha)
      if (still) scene.draw(ctx)
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    let frame = 0
    let last = 0
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      if (document.hidden || now - last < 1000 / FPS - 2) return
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / FPS
      last = now
      scene.step(dt)
      scene.draw(ctx)
    }
    if (!still) frame = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', fit)
      theme.disconnect()
    }
  }, [on])

  if (!on) return null
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-1 size-full"
    />
  )
}
