import { describe, expect, it } from 'vitest'
import { conversationTitle, undecided } from './conversation-title'

describe('conversationTitle', () => {
  it('składa pytanie w jedną linię', () => {
    expect(conversationTitle('  Ułóż mi\n\nplan  dnia ')).toBe('Ułóż mi plan dnia')
  })
  it('puste pytanie to „rozmowa”', () => {
    expect(conversationTitle(' \n ')).toBe('rozmowa')
  })
  it('długie tnie na słowie i dodaje wielokropek', () => {
    const title = conversationTitle(`${'słowo '.repeat(30)}koniec`)
    expect(title.length).toBeLessThanOrEqual(81)
    expect(title.endsWith('słowo…')).toBe(true)
  })
})

describe('undecided', () => {
  it('liczy propozycje i zmiany bez decyzji', () => {
    expect(
      undecided([
        { proposals: [{}, {}], changes: [{}], decisions: { p0: 'idea' } },
        { proposals: [], changes: [{}, {}], decisions: { c0: 'applied', c1: 'skipped' } },
      ]),
    ).toBe(2)
  })
})
