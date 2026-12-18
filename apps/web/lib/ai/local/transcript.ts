import type { Param, UserBlock } from '../runner'
import type { PromptBlock } from './protocol'

// Agent SDK nie przyjmuje gotowych tur asystenta, więc historia rozmowy (te same wiadomości
// i notatki o decyzjach co dla API) idzie do lokalnego Claude jako zapis w jednej wiadomości,
// przed bieżącym pytaniem. Z historii bierzemy sam tekst — tak jak zapisujemy ją dla API.

const ROLE = { user: 'osoba', assistant: 'asystent' } as const

function textOf(content: Param['content']): string {
  if (typeof content === 'string') return content
  return (content ?? [])
    .flatMap((b) => (b.type === 'text' ? [b.text] : []))
    .join('\n\n')
    .trim()
}

/**
 * Blok Messages API w postaci protokołu (tekst, zdjęcie, PDF) — dla bieżącego pytania i wyników
 * narzędzi. Inne bloki (np. dokument tekstowy, plik z adresu) odpadają.
 */
export function promptBlock(block: UserBlock): PromptBlock[] {
  if (block.type === 'text') return [{ type: 'text', text: block.text }]
  if (block.type === 'image' && block.source.type === 'base64')
    return [
      {
        type: 'image',
        source: { type: 'base64', media_type: block.source.media_type, data: block.source.data },
      },
    ]
  if (
    block.type === 'document' &&
    block.source.type === 'base64' &&
    block.source.media_type === 'application/pdf'
  )
    return [
      {
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: block.source.data },
        ...(block.title && { title: block.title }),
      },
    ]
  return []
}

/** Wiadomość dla lokalnego Claude: zapis wcześniejszej rozmowy, potem bieżące pytanie (z plikami). */
export function localPrompt(history: Param[], message: UserBlock[]): PromptBlock[] {
  const turns = history.flatMap((m) => {
    const text = textOf(m.content)
    return (m.role === 'user' || m.role === 'assistant') && text
      ? [{ role: ROLE[m.role], text }]
      : []
  })
  const current = message.flatMap(promptBlock)
  if (!turns.length) return current
  const transcript = [
    '[wcześniejsza rozmowa w tym czacie — tylko do kontekstu; odpowiedz na pytanie pod nią]',
    ...turns.map((t) => `${t.role}:\n${t.text}`),
    '[koniec wcześniejszej rozmowy]',
  ].join('\n\n')
  return [{ type: 'text', text: transcript }, ...current]
}
