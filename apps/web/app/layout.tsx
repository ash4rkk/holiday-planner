import type { Metadata, Viewport } from 'next'
import { Atkinson_Hyperlegible, Red_Hat_Display } from 'next/font/google'
import { ThemeProvider } from 'next-themes'
import type { ReactNode } from 'react'
import { ServiceWorker } from '@/components/pwa/sw-register'
import { ThemeColor } from '@/components/pwa/theme-color'
import { THEME_IDS } from '@/lib/themes'
import './globals.css'

const atkinson = Atkinson_Hyperlegible({
  weight: ['400', '700'],
  style: ['normal', 'italic'],
  subsets: ['latin', 'latin-ext'],
  variable: '--font-atkinson',
  display: 'swap',
})

// Nagłówki, pogrubienia i liczby (godziny, kwoty); tekst zostaje w Atkinson.
const redHat = Red_Hat_Display({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-red-hat',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Planer',
  description: 'Planer wakacji',
  applicationName: 'Planer',
  appleWebApp: { capable: true, title: 'Planer', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icons/192.png', apple: '/icons/apple-180.png' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Kolor pasków systemowych: <ThemeColor> (z motywu aplikacji, nie systemu).
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pl" className={`${atkinson.variable} ${redHat.variable}`} suppressHydrationWarning>
      <body>
        <ServiceWorker>
          <ThemeProvider
            attribute="data-theme"
            defaultTheme="system"
            enableSystem
            themes={THEME_IDS}
          >
            <ThemeColor />
            {children}
          </ThemeProvider>
        </ServiceWorker>
      </body>
    </html>
  )
}
