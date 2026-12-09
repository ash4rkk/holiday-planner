'use client'

import { useEffect, useState } from 'react'
import { greetings } from '@/lib/greetings'

/** Jak długo słowo stoi, zanim zacznie znikać, i ile trwa samo znikanie (ms). */
const HOLD = 3200
const OUT = 600

/**
 * Słowo powitania zmieniające się na przemian (polskie i w języku kraju wyjazdu): miękkie
 * wyłonienie z rozmycia i zniknięcie w górę, jak ekran powitalny przy pierwszym uruchomieniu
 * systemu. Przy „ogranicz ruch” zostaje samo przenikanie (`globals.css`).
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
  return (
    // aria-live wyłączone: czytnik ekranu dostaje jedno stałe powitanie, nie każdą zmianę.
    <span aria-hidden="true" key={index} className={leaving ? 'greet-out' : 'greet-in'}>
      {word}
    </span>
  )
}
