import type { AiKind } from '@planer/core'
import { describe, expect, it } from 'vitest'
import { type AiPath, choosePath } from './path'

const kinds: AiKind[] = ['chat', 'import', 'place']
const bools = [false, true]

/** Oczekiwana droga dla każdej kombinacji — tabelka zamiast drugiej implementacji. */
const table: {
  configured: boolean
  enabled: boolean
  connected: boolean
  viaApi: boolean
  path: AiPath
}[] = [
  { configured: false, enabled: false, connected: false, viaApi: false, path: 'api' },
  { configured: false, enabled: true, connected: true, viaApi: false, path: 'api' },
  { configured: false, enabled: true, connected: false, viaApi: false, path: 'api' },
  { configured: true, enabled: false, connected: false, viaApi: false, path: 'api' },
  { configured: true, enabled: false, connected: true, viaApi: false, path: 'api' },
  { configured: true, enabled: true, connected: true, viaApi: false, path: 'local' },
  { configured: true, enabled: true, connected: false, viaApi: false, path: 'unavailable' },
  { configured: true, enabled: true, connected: false, viaApi: true, path: 'api' },
  { configured: true, enabled: true, connected: true, viaApi: true, path: 'api' },
]

describe('wybór drogi AI', () => {
  for (const kind of kinds)
    for (const row of table)
      it(`${kind}: ${JSON.stringify(row)}`, () => {
        expect(choosePath({ ...row, kind })).toBe(row.path)
      })

  it('przy włączonym lokalnym Claude bez połączenia nigdy nie wychodzi API bez „przez API”', () => {
    for (const kind of kinds)
      expect(choosePath({ configured: true, enabled: true, connected: false, kind })).toBe(
        'unavailable',
      )
  })

  it('bez sekretu zawsze API', () => {
    for (const kind of kinds)
      for (const enabled of bools)
        for (const connected of bools)
          for (const viaApi of bools)
            expect(choosePath({ configured: false, enabled, connected, viaApi, kind })).toBe('api')
  })
})
