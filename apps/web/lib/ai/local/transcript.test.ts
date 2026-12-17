import { describe, expect, it } from 'vitest'
import { localPrompt } from './transcript'

// Agent SDK nie przyjmuje gotowych tur asystenta: historia rozmowy idzie jako zapis w jednej
// wiadomości, przed bieżącym pytaniem z faktami dnia.

describe('zapis rozmowy dla lokalnego Claude', () => {
  it('bez historii: samo bieżące pytanie', () => {
    expect(localPrompt([], [{ type: 'text', text: 'co dziś?' }])).toEqual([
      { type: 'text', text: 'co dziś?' },
    ])
  })

  it('historia w kolejności, z rolami i notatką o decyzjach, a pytanie z faktami na końcu', () => {
    const blocks = localPrompt(
      [
        { role: 'user', content: [{ type: 'text', text: '[pyta: Ania]\ngdzie zjeść?' }] },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Proponuję Bistro.' },
            { type: 'text', text: '[decyzje osób przy tych propozycjach]\n1. Bistro: dodane' },
          ],
        },
        { role: 'user', content: 'a potem?' },
        { role: 'assistant', content: [{ type: 'text', text: 'Spacer nad rzeką.' }] },
      ],
      [{ type: 'text', text: '[pyta: Tomek]\nco dziś?\n\npogoda: 12°C' }],
    )
    expect(blocks).toHaveLength(2)
    const [history, question] = blocks
    expect(question).toEqual({ type: 'text', text: '[pyta: Tomek]\nco dziś?\n\npogoda: 12°C' })
    const text = (history as { text: string }).text
    const order = [
      '[pyta: Ania]\ngdzie zjeść?',
      'Proponuję Bistro.',
      '1. Bistro: dodane',
      'a potem?',
      'Spacer nad rzeką.',
    ].map((part) => text.indexOf(part))
    expect(order.every((i) => i >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // Role widać w zapisie: pytania osób i odpowiedzi asystenta są rozróżnione.
    expect(text.match(/^osoba:$/gm)).toHaveLength(2)
    expect(text.match(/^asystent:$/gm)).toHaveLength(2)
  })

  it('pliki z bieżącego pytania zostają blokami (zdjęcie przed tekstem)', () => {
    const image = {
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: 'AAAA' },
    }
    expect(localPrompt([], [image, { type: 'text', text: 'odczytaj' }])).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
      { type: 'text', text: 'odczytaj' },
    ])
  })
})
