'use client'

import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'
import { themeLabel } from '@/lib/themes'

/** Wybrany motyw jako wartość w wierszu ustawień. */
export function ThemeValue() {
  const { theme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted && theme ? themeLabel(theme) : null
}
