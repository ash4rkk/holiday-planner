// Motywy aplikacji. Kolory są tylko w `app/globals.css` (bloki `[data-theme="…"]`); tu nazwy,
// podpisy i to, czy motyw jest ciemny — od tego zależą mapa (ciemne kafelki) i sceny pogody na kartach.

export type ThemeInfo = { id: string; label: string; dark: boolean }

export const THEMES: ThemeInfo[] = [
  { id: 'light', label: 'jasny', dark: false },
  { id: 'piasek', label: 'piasek', dark: false },
  { id: 'mgla', label: 'mgła', dark: false },
  { id: 'dark', label: 'ciemny', dark: true },
  { id: 'noc', label: 'noc', dark: true },
  { id: 'las', label: 'las', dark: true },
  { id: 'espresso', label: 'espresso', dark: true },
  { id: 'grafit', label: 'grafit', dark: true },
]

export const THEME_IDS = THEMES.map((t) => t.id)

const DARK = new Set(THEMES.filter((t) => t.dark).map((t) => t.id))

/** Czy motyw (albo `data-theme` dokumentu) jest ciemny; „system” rozwiązuje się do light/dark. */
export function isDarkTheme(theme: string | null | undefined): boolean {
  return Boolean(theme && DARK.has(theme))
}

/** Czy bieżący dokument ma ciemny motyw. Tylko w przeglądarce. */
export function documentIsDark(): boolean {
  return isDarkTheme(document.documentElement.dataset.theme)
}

export function themeLabel(theme: string | undefined): string | undefined {
  if (theme === 'system') return 'jak w systemie'
  return THEMES.find((t) => t.id === theme)?.label ?? theme
}
