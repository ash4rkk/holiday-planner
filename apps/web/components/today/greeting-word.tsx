'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { greetings } from '@/lib/greetings'

/** Jak długo słowo stoi, zanim zacznie znikać, i ile trwa samo znikanie (ms). */
const HOLD = 3200
const OUT = 600

/**
 * Słowo powitania zmieniające się na przemian (polskie i w języku kraju wyjazdu): miękkie
 * wyłonienie z rozmycia i zniknięcie w górę, jak ekran powitalny przy pierwszym uruchomieniu
 * systemu. Miejsce na słowo zmienia szerokość sprężyną, więc imię za nim dojeżdża płynnie zamiast
 * skakać. Przy „ogranicz ruch” zostaje samo przenikanie (`globals.css`).
 */
export function GreetingWord({ country }: { country?: string }) {
  const words = greetings(country)
  const [index, setIndex] = useState(0)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (words.length < 2) return
    const out = setTimeout(() => setLeaving(true), HOLD)
    const next = setTimeout(() => {
      setLeaving(false)
      setIndex((i) => (i + 1) % words.length)
    }, HOLD + OUT)
    return () => {
      clearTimeout(out)
      clearTimeout(next)
    }
  }, [index, words.length])

  const word = words[index % words.length]
  // Szerokość nowego słowa z niewidocznej kopii; jeszcze raz po wczytaniu czcionek.
  const measure = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState<number>()
  useLayoutEffect(() => {
    const el = measure.current
    if (!el) return
    const set = () => setWidth(el.getBoundingClientRect().width)
    set()
    void document.fonts?.ready.then(set)
  }, [word])

  return (
    // aria-live wyłączone: czytnik ekranu dostaje jedno stałe powitanie, nie każdą zmianę.
    <span aria-hidden="true" className="greet-slot" style={{ width }}>
      <span key={index} className={leaving ? 'greet-out' : 'greet-in'}>
        {word}
      </span>
      <span ref={measure} className="invisible absolute top-0 left-0">
        {word}
      </span>
    </span>
  )
}
