// Service worker budowany po `next build` i zapisany jako zwykły plik public/sw.js.
// Wcześniej budowała go trasa app/serwist/[path] przy pierwszym zapytaniu, ale przy cacheComponents
// Next nie robi z niej plików statycznych, a w obrazie standalone nie ma ani app/sw.ts, ani esbuild —
// produkcja nie umiała podać nowej wersji i telefony zostawały przy starym workerze.
// Adres /sw.js, nie dawny /serwist/sw.js: ten stary Cloudflare trzymał w cache bez końca.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createSerwistRoute } from '@serwist/turbopack'

const { generateStaticParams, GET } = createSerwistRoute({
  swSrc: 'app/sw.ts',
  useNativeEsbuild: true,
  additionalPrecacheEntries: [{ url: '/offline', revision: 'offline-1' }],
})

const out = new URL('../public/', import.meta.url)
mkdirSync(out, { recursive: true })
const files = await generateStaticParams()
for (const { path } of files) {
  const body = await (await GET(null, { params: Promise.resolve({ path }) })).text()
  if (!body) throw new Error(`pusty plik service workera: ${path}`)
  writeFileSync(new URL(path, out), body)
  console.log(`sw: public/${path} (${Math.round(body.length / 1024)} KiB)`)
}
if (!files.some((f) => f.path === 'sw.js')) throw new Error('brak sw.js w wyniku Serwista')
