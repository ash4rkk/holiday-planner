import { describe, expect, it } from 'vitest'
import { isPlanningQuestion } from './planning'

describe('isPlanningQuestion', () => {
  it('łapie pytania wysyłane przez aplikację', () => {
    expect(isPlanningQuestion('ułóż dzień czwartek, 10 grudnia (2026-12-10) z pomysłów')).toBe(true)
    expect(isPlanningQuestion('plan B na deszcz: czwartek (2026-12-10), deszcz 14–17')).toBe(true)
    expect(isPlanningQuestion('sprawdź godziny otwarcia: Bastion Rybacki')).toBe(true)
  })
  it('łapie prośby pisane ręcznie, także bez ogonków i wielką literą', () => {
    expect(isPlanningQuestion('Ułóż mi plan z pomysłów')).toBe(true)
    expect(isPlanningQuestion('uloz mi dzien')).toBe(true)
    expect(isPlanningQuestion('Możesz rozplanuj jutro?')).toBe(true)
  })
  it('nie łapie zwykłych pytań ani słów, które tylko zawierają te litery', () => {
    expect(isPlanningQuestion('ile wydamy łącznie?')).toBe(false)
    expect(isPlanningQuestion('ułóżmy to później')).toBe(false)
    expect(isPlanningQuestion('plan bardzo napięty?')).toBe(false)
  })
})
