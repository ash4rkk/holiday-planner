import { describe, expect, it } from 'vitest'
import { parseTripForm } from './trip-form'

const form = (fields: Record<string, string>) => {
  const f = new FormData()
  f.set('title', 'Rzym')
  f.set('travelBufferMin', '10')
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

describe('podróżni w formularzu wyjazdu', () => {
  it('liczba podróżnych z formularza, domyślnie 2', () => {
    const three = parseTripForm(form({ travelers: '3' }))
    expect(three.ok && three.data.travelers).toBe(3)
    const none = parseTripForm(form({}))
    expect(none.ok && none.data.travelers).toBe(2)
  })

  it('co najmniej jedna osoba, pełna liczba', () => {
    const zero = parseTripForm(form({ travelers: '0' }))
    expect(!zero.ok && zero.state.errors.travelers).toBe('co najmniej 1')
    const half = parseTripForm(form({ travelers: '1.5' }))
    expect(half.ok).toBe(false)
  })
})
