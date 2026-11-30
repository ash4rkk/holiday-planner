import { describe, expect, it } from 'vitest'
import { eachSafe, serialByKey } from './each'

describe('eachSafe (BUGS.md #11)', () => {
  it('błąd jednego elementu nie zatrzymuje kolejnych', async () => {
    const done: number[] = []
    const failed: number[] = []
    await eachSafe(
      [1, 2, 3],
      async (n) => {
        if (n === 1) throw new Error('uszkodzony dokument')
        done.push(n)
      },
      (n) => {
        failed.push(n)
      },
    )
    expect(done).toEqual([2, 3])
    expect(failed).toEqual([1])
  })
})

describe('serialByKey (BUGS.md #21)', () => {
  it('zadania jednego klucza nie nakładają się, inne klucze idą równolegle, błąd nie blokuje kolejki', async () => {
    const serial = serialByKey()
    const log: string[] = []
    const job =
      (name: string, ms: number, fail = false) =>
      async () => {
        log.push(`start ${name}`)
        await new Promise((r) => setTimeout(r, ms))
        log.push(`koniec ${name}`)
        if (fail) throw new Error(name)
      }
    await Promise.allSettled([
      serial('a', job('a1', 30, true)),
      serial('a', job('a2', 5)),
      serial('b', job('b1', 5)),
    ])
    expect(log.indexOf('start a2')).toBeGreaterThan(log.indexOf('koniec a1'))
    expect(log.indexOf('start b1')).toBeLessThan(log.indexOf('koniec a1'))
    expect(log).toContain('koniec a2')
  })
})
