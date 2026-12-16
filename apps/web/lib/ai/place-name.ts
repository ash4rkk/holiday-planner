import 'server-only'
import { z } from 'zod'
import { WORST_CASE } from '@/lib/ai/budget'
import { AI_MODEL_SMALL, aiConfigured } from '@/lib/ai/client'
import { runTurn } from '@/lib/ai/runner'
import { memoCache } from '@/lib/memo-cache'

// Mapy Google po polsku udostępniają przetłumaczone nazwy („Baszta Rybacka”, „Zamek Królewski
// w Budapeszcie”), a link nie ma współrzędnych. OpenStreetMap zna nazwy oryginalne
// („Halászbástya”) — AI zamienia jedne na drugie, potem szuka zwykły geokoder.

const INSTRUCTIONS = `Dostajesz nazwę miejsca (często przetłumaczoną na polski) i czasem adres lub miasto. Podaj zapytanie do wyszukiwarki OpenStreetMap: oficjalną nazwę miejsca w języku lokalnym (albo angielską, gdy lokalnej nie znasz), przecinek, miasto w języku lokalnym, np. „Halászbástya, Budapest”. Gdy nie wiesz, o jakie miejsce chodzi, zwróć null — nie zgaduj.`

const Answer = z.object({
  query: z
    .string()
    .nullable()
    .describe('np. „Halászbástya, Budapest”; null, gdy nie wiadomo, o jakie miejsce chodzi'),
})

const cache = memoCache<string | null>(30 * 24 * 60 * 60_000)

/**
 * Oryginalna nazwa miejsca z miastem do geokodowania albo undefined (AI wyłączone, limit
 * wyczerpany, błąd, nieznane miejsce). Wynik w pamięci na 30 dni — to samo miejsce kosztuje raz.
 */
export async function originalPlaceQuery(
  place: { name: string; address?: string; near?: string },
  userId: string | null = null,
): Promise<string | undefined> {
  if (!aiConfigured() || !place.name.trim()) return undefined
  const text = [place.name, place.address, place.near && `okolica: ${place.near}`]
    .filter(Boolean)
    .join('\n')
    .slice(0, 500)
  try {
    const query = await cache(text.toLowerCase(), async () => {
      const result = await runTurn(
        {
          kind: 'place',
          userId,
          model: AI_MODEL_SMALL,
          effort: 'low',
          maxTokens: 1000,
          system: [{ text: INSTRUCTIONS }],
          message: [{ type: 'text', text }],
          output: Answer,
          worstRound: WORST_CASE.place,
          maxRetries: 1,
          timeoutMs: 20_000,
        },
        {},
      )
      if (result.stop === 'budget') throw new Error('limit AI')
      if (result.stop === 'refusal') return null
      return result.output?.query?.trim().slice(0, 200) || null
    })
    return query ?? undefined
  } catch (error) {
    console.warn('[ai] nazwa miejsca', String(error))
    return undefined
  }
}
