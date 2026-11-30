import { beforeEach, describe, expect, it, vi } from 'vitest'

// BUGS.md #3: akcje serwera dostają id wyjazdu od klienta; nie-UUID nie może trafić do Postgresa.
const getDb = vi.fn(() => {
  throw new Error('zapytanie do bazy z nieprawidłowym id')
})
vi.mock('server-only', () => ({}))
vi.mock('@planer/core/db', async (orig) => ({
  ...(await orig<typeof import('@planer/core/db')>()),
  getDb,
}))

const { patchTrip } = await import('./trips')
const { revokeShareLinks } = await import('./share-links')

describe('id wyjazdu spoza UUID', () => {
  beforeEach(() => {
    getDb.mockClear()
  })

  it('patchTrip nic nie robi i nie pyta bazy', async () => {
    await expect(patchTrip('nie-uuid', { archived: true })).resolves.toBeUndefined()
    await expect(patchTrip('', { archived: true })).resolves.toBeUndefined()
    expect(getDb).not.toHaveBeenCalled()
  })

  it('revokeShareLinks nic nie robi i nie pyta bazy', async () => {
    await expect(revokeShareLinks('1; drop table')).resolves.toBeUndefined()
    expect(getDb).not.toHaveBeenCalled()
  })
})
