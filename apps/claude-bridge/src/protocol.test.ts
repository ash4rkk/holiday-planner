import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Pośrednik ma własną kopię protokołu (nie importuje webu, da się go usunąć w całości).
// Ten test pilnuje, żeby obie kopie się nie rozjechały — różnić się może tylko komentarz na górze.

const body = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replace(/^(\/\/.*\n)+/, '')

describe('protokół pośrednika', () => {
  it('kopia w pośredniku jest taka sama jak w webie', () => {
    expect(body('./protocol.ts')).toBe(body('../../web/lib/ai/local/protocol.ts'))
  })
})
