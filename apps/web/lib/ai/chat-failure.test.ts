import { describe, expect, it } from 'vitest'
import { answerEnd, chatFailure } from './chat-failure'
import { LocalError } from './local/queue'

// Co czat pokazuje, gdy tura się nie udała: komunikat i czy proponować „ponów przez API”.

describe('chatFailure', () => {
  it.each([
    ['unavailable', 'lokalny Claude niepołączony'],
    ['disconnected', 'lokalny Claude się rozłączył'],
    ['limit', 'lokalny Claude: wyczerpany limit subskrypcji'],
    ['auth', 'lokalny Claude: trzeba zalogować się na komputerze (claude login)'],
    ['other', 'lokalny Claude nie odpowiedział'],
  ] as const)('lokalny Claude %s → „%s” i „ponów przez API”', (kind, message) => {
    expect(chatFailure(new LocalError(kind), false)).toEqual({ message, viaApi: true })
  })

  it('przerwanie przez osobę: „przerwano”, bez ponawiania przez API', () => {
    expect(chatFailure(new LocalError('aborted'), true)).toEqual({
      message: 'przerwano',
      viaApi: false,
    })
    expect(chatFailure(new LocalError('disconnected'), true)).toEqual({
      message: 'przerwano',
      viaApi: false,
    })
  })

  it('błąd API nie proponuje „przez API” (to już było API)', () => {
    expect(chatFailure(new Error('500'), false)).toEqual({
      message: 'AI nie odpowiedziało — spróbuj ponownie',
      viaApi: false,
    })
  })
})

describe('answerEnd', () => {
  it('bez błędu: zapisany tekst odpowiedzi', () => {
    expect(answerEnd({ answer: 'Jutro Belém.', proposals: 0 })).toEqual({
      save: 'Jutro Belém.',
    })
  })

  it('lokalny Claude odpadł w trakcie: tekst częściowy zostaje z dopiskiem, a czat proponuje API', () => {
    expect(
      answerEnd({ answer: 'Jutro ', proposals: 0, failure: new LocalError('disconnected') }),
    ).toEqual({
      save: 'Jutro\n\n_(lokalny Claude się rozłączył)_',
      failure: { message: 'lokalny Claude się rozłączył', viaApi: true },
    })
  })

  it('nic nie przyszło: bez zapisu, sam błąd z „ponów przez API”', () => {
    expect(answerEnd({ answer: ' ', proposals: 0, failure: new LocalError('limit') })).toEqual({
      error: { message: 'lokalny Claude: wyczerpany limit subskrypcji', viaApi: true },
    })
  })

  it('same propozycje bez tekstu też się zapisują', () => {
    expect(answerEnd({ answer: '', proposals: 2, failure: new LocalError('other') })).toEqual({
      save: '(brak odpowiedzi)\n\n_(lokalny Claude nie odpowiedział)_',
      failure: { message: 'lokalny Claude nie odpowiedział', viaApi: true },
    })
  })

  it('przerwane przez osobę: tekst z „przerwano”, bez propozycji API', () => {
    expect(
      answerEnd({
        answer: 'Jutro',
        proposals: 0,
        failure: new LocalError('aborted'),
        stopped: true,
      }),
    ).toEqual({ save: 'Jutro\n\n_(przerwano)_' })
  })
})
