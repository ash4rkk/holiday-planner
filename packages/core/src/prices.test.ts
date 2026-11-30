import { describe, expect, it } from 'vitest'
import { priceInText } from './prices'

// Zdania wzięte wprost z kart wyjazdu do Budapesztu.

describe('priceInText', () => {
  it.each([
    [
      'Bilet ok. 3 000–4 000 HUF (przybl.). Bilety: https://mnm.hu',
      { value: 3000, currency: 'HUF', max: 4000 },
    ],
    ['bilet ok. 6 000–9 000 HUF (przybl.)', { value: 6000, currency: 'HUF', max: 9000 }],
    [
      'Orientacyjnie 10 000–18 000 HUF/os. Rezerwacja wskazana.',
      { value: 10000, currency: 'HUF', max: 18000 },
    ],
    [
      'Kawa z ciastem ok. 6 000–10 000 HUF/os. (przybl.)',
      { value: 6000, currency: 'HUF', max: 10000 },
    ],
    [
      'Cena: ok. 2 000–2 500 HUF w jedną stronę (przybl.).',
      { value: 2000, currency: 'HUF', max: 2500 },
    ],
    ['Szacunkowo kawa ok. 1 500–2 500 HUF.', { value: 1500, currency: 'HUF', max: 2500 }],
    ['Bilet 2500 Ft', { value: 2500, currency: 'HUF' }],
    ['wstęp 12,50 €', { value: 12.5, currency: 'EUR' }],
    ['bilety 40 zł', { value: 40, currency: 'PLN' }],
  ])('%s', (text, expected) => expect(priceInText(text)?.amount).toEqual(expected))

  it.each([
    'Dostępny całą dobę, za darmo.',
    'Wstęp wolny; godziny świąteczne sprawdź.',
    'Zwykle pon–pt ok. 9–16:30, w weekendy krócej.',
    'Czas: 15–30 min, najlepiej po zmroku.',
    'Cena orientacyjnie kilka tys. HUF, tańsza dla obywateli UE – sprawdź.',
    'Zwykle wt–nd 10–18, pon zamknięte.',
    'Mury i widok za darmo, teren zwykle dostępny całą dobę.',
  ])('nie cena: %s', (text) => expect(priceInText(text)).toBeUndefined())

  it('z dwóch cen w zdaniu bierze pierwszą', () => {
    const found = priceInText(
      'nawa ok. 1 000–2 500 HUF, taras widokowy dodatkowo ok. 1 500–2 500 HUF (przybl.)',
    )
    expect(found?.amount).toEqual({ value: 1000, currency: 'HUF', max: 2500 })
  })

  it('zakres do podmiany obejmuje „ok.” i „(przybl.)”', () => {
    const text = 'Bilet ok. 3 000–4 000 HUF (przybl.). Dalej coś.'
    const found = priceInText(text)
    expect(text.slice(found?.start, found?.end)).toBe('ok. 3 000–4 000 HUF (przybl.)')
    expect(`${text.slice(0, found?.start)}/+3000-4000 HUF${text.slice(found?.end)}`).toBe(
      'Bilet /+3000-4000 HUF. Dalej coś.',
    )
  })

  it('zna ceny na osobę', () => {
    expect(priceInText('Orientacyjnie 8 000–12 000 HUF/os.')?.perPerson).toBe(true)
    expect(priceInText('Bilet ok. 3 000 HUF')?.perPerson).toBe(false)
  })
})
