'use client'

import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'

/** Tło motywów (`--bg` w globals.css) dla pierwszego malowania, zanim znamy motyw z aplikacji. */
const LIGHT = '#f3f1ed'
const DARK = '#1e1e22'

/**
 * Kolor pasków systemowych w PWA (Android bierze go z `<meta name="theme-color">`) z motywu
 * wybranego w aplikacji, a nie z motywu systemu: przy ciemnym motywie aplikacji i jasnym systemie
 * pasek u góry miał inny kolor niż strona. Po wczytaniu to token `--bg`, więc pasek zlewa się z tłem.
 * React 19 przenosi `<meta>` do `<head>` sam.
 */
export function ThemeColor() {
  const { resolvedTheme } = useTheme()
  const [bg, setBg] = useState<string | null>(null)
  useEffect(() => {
    if (!resolvedTheme) return
    setBg(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || null)
  }, [resolvedTheme])
  if (bg) return <meta name="theme-color" content={bg} />
  return (
    <>
      <meta name="theme-color" content={LIGHT} media="(prefers-color-scheme: light)" />
      <meta name="theme-color" content={DARK} media="(prefers-color-scheme: dark)" />
    </>
  )
}
