/// <reference lib="webworker" />
import { defaultCache } from '@serwist/turbopack/worker'
import {
  CacheableResponsePlugin,
  CacheFirst,
  NetworkFirst,
  NetworkOnly,
  type PrecacheEntry,
  Serwist,
  type SerwistGlobalConfig,
} from 'serwist'
import { randomId, shareStore } from '../lib/share-store'

// Service worker Planera: precache zasobów builda, strony i dane RSC odwiedzonych ekranów
// (NetworkFirst z defaultCache), więc wyjazd otwiera się bez zasięgu. Karty i tak są w IndexedDB.

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined
  }
}

declare const self: ServiceWorkerGlobalScope

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Załączniki są niezmienne (nowa wersja = nowe id): z pamięci, sieć tylko za pierwszym razem.
    // Tę samą pamięć wypełnia z góry lib/offline-files.ts. Tylko 200 — przekierowanie Access nie trafi do cache.
    {
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && /^\/api\/attachments\/[0-9a-f-]{36}$/.test(url.pathname),
      handler: new CacheFirst({
        cacheName: 'attachments',
        plugins: [new CacheableResponsePlugin({ statuses: [200] })],
      }),
    },
    // Mapa offline (lib/offline-map.ts): kafelki, czcionki i sprite OpenFreeMap są wersjonowane
    // w adresie, więc z pamięci. Style i TileJSON zmieniają się co tydzień (nowa wersja kafelków) —
    // najpierw sieć, a bez zasięgu zapisana wersja, która wskazuje na zapisane kafelki.
    {
      matcher: ({ url }) =>
        url.hostname === 'tiles.openfreemap.org' &&
        /^\/(?:planet\/[^/]+\/|natural_earth\/|fonts\/|sprites\/)/.test(url.pathname),
      handler: new CacheFirst({
        cacheName: 'map-tiles',
        plugins: [new CacheableResponsePlugin({ statuses: [200] })],
      }),
    },
    {
      matcher: ({ url }) =>
        url.hostname === 'tiles.openfreemap.org' &&
        /^\/(?:styles\/[^/]+|planet)$/.test(url.pathname),
      handler: new NetworkFirst({
        cacheName: 'map-tiles',
        networkTimeoutSeconds: 4,
        plugins: [new CacheableResponsePlugin({ statuses: [200] })],
      }),
    },
    // Status sesji, eksport, AI i skrzynka udostępnień zawsze z sieci — defaultCache trzymałby je 24 h mimo no-store.
    {
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && /^\/api\/(?:session|export|ai|inbox)(?:\/|$)/.test(url.pathname),
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [{ url: '/offline', matcher: ({ request }) => request.destination === 'document' }],
  },
})

// „Udostępnij → Planer” (share_target w manifeście): dane do IndexedDB i przejście na ekran wyboru
// wyjazdu. Działa bez sieci; nasz nasłuch jest przed Serwistem, więc to on odpowiada na ten POST.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.pathname !== '/share/receive') return
  // Kopia przed odczytem: gdy nasz odczyt się nie uda, to samo żądanie idzie jeszcze do serwera.
  const original = event.request.clone()
  event.respondWith(
    (async () => {
      const share = (query = '') =>
        Response.redirect(new URL(`/share${query}`, self.location.origin).href, 303)
      // Każdy wyjątek tutaj to ekran „ERR_FAILED” zamiast planera (widziane na Androidzie przy
      // udostępnianiu z Map w pływającym oknie), więc obie ścieżki mają zapas.
      let form: FormData
      try {
        form = await event.request.formData()
      } catch (error) {
        console.warn('[share] odczyt formularza', error)
        // Serwer ma własną obsługę udostępnienia bez service workera (dane w adresie, bez plików).
        return fetch(original).catch(() => share())
      }
      const text = (key: string) => {
        const value = form.get(key)
        return typeof value === 'string' && value.trim() ? value : undefined
      }
      try {
        await shareStore.put('pending', {
          id: randomId(),
          title: text('title'),
          text: text('text'),
          url: text('url'),
          files: form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0),
          createdAt: Date.now(),
        })
        return share()
      } catch (error) {
        console.warn('[share] zapis w IndexedDB', error)
        // Bez IndexedDB: tekst w adresie (ekran /share czyta go z parametrów), pliki przepadają.
        const params = new URLSearchParams()
        for (const key of ['title', 'text', 'url']) {
          const value = text(key)
          if (value) params.set(key, value.slice(0, 2000))
        }
        return share(`?${params}`)
      }
    })(),
  )
})

// Web Push: przypomnienia z kart (worker) i zmiany drugiej osoby (serwer sync).
self.addEventListener('push', (event) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {}
  try {
    data = event.data?.json() ?? {}
  } catch {
    data = { body: event.data?.text() }
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'Planer', {
      body: data.body,
      tag: data.tag,
      icon: '/icons/192.png',
      data: { url: data.url ?? '/' },
    }),
  )
})

// Dotknięcie powiadomienia: otwarte okno Planera przechodzi do karty, inaczej nowe okno.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(
    (event.notification.data as { url?: string })?.url ?? '/',
    self.location.origin,
  ).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const client = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (client) {
        await client.focus()
        await client.navigate(url)
      } else await self.clients.openWindow(url)
    })(),
  )
})

serwist.addEventListeners()
