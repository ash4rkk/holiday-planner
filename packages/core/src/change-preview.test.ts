import { describe, expect, it } from 'vitest'
import { changePreview } from './change-preview'

// Podgląd karty ze zmianą AI: cała treść, zmieniana linia przekreślona, nowa pod nią.

const id = 'k1'

describe('changePreview', () => {
  it('podmieniona linia: stara przekreślona, nowa zaraz pod nią', () => {
    const lines = ['Zamek', 'wejście od południa', 'zabrać wodę']
    expect(
      changePreview(lines, {
        cardId: id,
        replaceLines: [{ old: 'wejście od południa', new: 'wejście od północy' }],
      }),
    ).toEqual([
      { text: 'Zamek', kind: 'same' },
      { text: 'wejście od południa', kind: 'old' },
      { text: 'wejście od północy', kind: 'new' },
      { text: 'zabrać wodę', kind: 'same' },
    ])
  })

  it('usunięta linia zostaje tylko przekreślona', () => {
    expect(
      changePreview(['Zamek', 'stara uwaga'], {
        cardId: id,
        replaceLines: [{ old: 'stara uwaga', new: '' }],
      }),
    ).toEqual([
      { text: 'Zamek', kind: 'same' },
      { text: 'stara uwaga', kind: 'old' },
    ])
  })

  it('dopisek i nowa kwota na końcu treści', () => {
    expect(
      changePreview(['Zamek'], {
        cardId: id,
        appendText: 'wejście od północy\nzabrać wodę',
        amount: { value: 30, currency: 'EUR' },
      }),
    ).toEqual([
      { text: 'Zamek', kind: 'same' },
      { text: 'wejście od północy', kind: 'new' },
      { text: 'zabrać wodę', kind: 'new' },
      { text: '/+30 EUR', kind: 'new' },
    ])
  })

  it('nowy tytuł i nowa kwota w tej samej linii: jeden przekreślony oryginał, jedna nowa linia', () => {
    expect(
      changePreview(['Termy Széchenyi /+3000 HUF', 'ręcznik'], {
        cardId: id,
        title: 'Łaźnie Széchenyi',
        replaceAmount: {
          old: { value: 3000, currency: 'HUF' },
          new: { value: 3000, max: 4000, currency: 'HUF' },
        },
      }),
    ).toEqual([
      { text: 'Termy Széchenyi /+3000 HUF', kind: 'old' },
      { text: 'Łaźnie Széchenyi /+3000-4000 HUF', kind: 'new' },
      { text: 'ręcznik', kind: 'same' },
    ])
  })

  it('tytuł pustej karty to nowa pierwsza linia', () => {
    expect(changePreview([], { cardId: id, title: 'Zamek' })).toEqual([
      { text: 'Zamek', kind: 'new' },
    ])
  })
})
