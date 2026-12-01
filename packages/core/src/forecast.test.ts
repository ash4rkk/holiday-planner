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

describe('dayForecast — śnieg to nie deszcz', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('godziny ze śniegiem nie trafiają do rainHours, deszczowe tak', async () => {
    const day = '2027-01-14'
    const hours = [10, 11, 12]
    vi.stubGlobal('fetch', async () =>
      Response.json({
        hourly: {
          time: hours.map((h) => `${day}T${String(h).padStart(2, '0')}:00`),
          precipitation_probability: [90, 90, 90],
          precipitation: [2, 2, 2],
          // 73 śnieg, 63 deszcz, 95 burza
          weather_code: [73, 63, 95],
        },
        daily: {
          time: [day],
          temperature_2m_max: [1],
          temperature_2m_min: [-4],
          precipitation_probability_max: [90],
        },
      }),
    )
    const out = await dayForecast({ lat: 50.1, lng: 19.9 }, day)
    expect(out?.rainHours).toEqual(['11', '12'])
  })
})
