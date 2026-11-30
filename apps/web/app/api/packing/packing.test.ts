import { addPackingItem } from '@planer/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'

// BUGS.md #4: bez `tripId` zapytanie miało `ne(id, '')` (błąd Postgresa), a jeden uszkodzony
// dokument wyjazdu wywracał całą odpowiedź.
const where = vi.fn()
let rows: { id: string; title: string; startDate: string | null; state: Uint8Array }[] = []
const chain = {
  select: () => chain,
  from: () => chain,
  innerJoin: () => chain,
  where: (cond: unknown) => {
    where(cond)
    return chain
  },
  orderBy: async () => rows,
}
vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth/user', () => ({ getCurrentUser: async () => ({ id: 'u', name: 'Arek' }) }))
vi.mock('@planer/core/db', async (orig) => ({
  ...(await orig<typeof import('@planer/core/db')>()),
  getDb: () => chain,
}))

const { GET } = await import('./route')

const docWithItem = (text: string) => {
  const doc = new Y.Doc()
  addPackingItem(doc, { text })
  return Y.encodeStateAsUpdate(doc)
}

describe('GET /api/packing', () => {
  beforeEach(() => {
    where.mockClear()
  })

  it('bez tripId nie wstawia pustego napisu do warunku', async () => {
    rows = []
    const res = await GET(new Request('http://x/api/packing'))
    expect(res.status).toBe(200)
    expect(where).toHaveBeenCalledWith(undefined)
  })

  it('uszkodzony dokument pomija, resztę zwraca', async () => {
    rows = [
      { id: 'a', title: 'Zły', startDate: null, state: new Uint8Array([255, 1, 2, 3]) },
      { id: 'b', title: 'Dobry', startDate: '2027-01-01', state: docWithItem('paszport') },
    ]
    const res = await GET(new Request('http://x/api/packing?tripId=nie-uuid'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { sources: { tripId: string }[] }
    expect(body.sources.map((s) => s.tripId)).toEqual(['b'])
  })
})
