import { describe, expect, it } from 'vitest'
import { importReply, MAX_ATTEMPTS } from './import-reply'

// Co kolejka importu w telefonie robi z odpowiedzią `/api/ai/import`.

describe('odpowiedź importu', () => {
  it('szkic', () => {
    expect(importReply(200, { draft: {} }, 0)).toEqual({ kind: 'draft' })
  })

  it('lokalny Claude niepołączony: czeka, bez zużywania prób', () => {
    expect(
      importReply(503, { error: 'lokalny Claude niepołączony', waitLocal: true }, MAX_ATTEMPTS - 1),
    ).toEqual({ kind: 'wait-local' })
  })

  it('błąd serwera: ponowienie z kolejną próbą, po ostatniej koniec', () => {
    expect(importReply(502, { error: 'AI nie odczytało pliku' }, 0)).toEqual({
      kind: 'retry',
      attempts: 1,
    })
    expect(importReply(503, { error: 'AI nie jest skonfigurowane' }, MAX_ATTEMPTS - 1)).toEqual({
      kind: 'permanent',
      error: 'AI nie jest skonfigurowane',
    })
  })

  it('błąd trwały (4xx) od razu kończy zadanie', () => {
    expect(importReply(422, { error: 'za duży' }, 0)).toEqual({
      kind: 'permanent',
      error: 'za duży',
    })
  })

  it('wygasła sesja: ponowienie bez liczenia próby', () => {
    expect(importReply(401, {}, 2)).toEqual({ kind: 'retry' })
  })
})
