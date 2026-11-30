import { afterEach, describe, expect, it, vi } from 'vitest'
import { dayForecast } from './forecast'

// BUGS.md #13: zła odpowiedź Open-Meteo rzucała wyjątek zamiast „brak prognozy”.
describe('dayForecast — zła odpowiedź', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('HTML zamiast JSON → undefined', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>przeciążenie</html>', { status: 200 }))
    await expect(dayForecast({ lat: 38.7, lng: -9.1 }, '2027-07-14')).resolves.toBeUndefined()
  })

  it('JSON bez pól godzinowych → undefined', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ reason: 'x' }))
    await expect(dayForecast({ lat: 38.7, lng: -9.1 }, '2027-07-14')).resolves.toBeUndefined()
  })
})

describe('dayForecast — niepełne dane dnia (BUGS.md #13, uzupełnienie)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('brak tablic w daily/hourly → zera zamiast wyjątku', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ hourly: { time: [] }, daily: {} }))
    await expect(dayForecast({ lat: 38.7, lng: -9.1 }, '2027-07-14')).resolves.toEqual({
      max: 0,
      min: 0,
      rain: 0,
      rainHours: [],
    })
  })
})
