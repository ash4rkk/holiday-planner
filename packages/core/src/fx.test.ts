import { describe, expect, it, vi } from 'vitest'

// BUGS.md #5: `/api/fx` sprawdza datę tylko wzorcem, więc `getRates` dostawał np. `9999-99-99`.
const getDb = vi.fn(() => {
  throw new Error('baza nie powinna być pytana')
})
vi.mock('./db', async (orig) => ({ ...(await orig<typeof import('./db')>()), getDb }))

const { getRates } = await import('./fx')

describe('getRates — złe daty', () => {
  it('pomija daty spoza kalendarza zamiast rzucać wyjątek', async () => {
    await expect(
      getRates(
        [
          { currency: 'EUR', date: '9999-99-99' },
          { currency: 'EUR', date: '2027-02-30' },
          { currency: 'CHF', date: '2027-13-01' },
        ],
        '2026-11-16',
      ),
    ).resolves.toEqual({})
    expect(getDb).not.toHaveBeenCalled()
  })
})
