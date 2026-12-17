import type { UsageLike } from '@planer/core'
import { z } from 'zod'
import type { AiGate } from './gate'
import { localUnavailable } from './local/queue'
import type { TurnResult, TurnSpec } from './runner'

// Mapy Google po polsku udostępniają przetłumaczone nazwy („Baszta Rybacka”, „Zamek Królewski
// w Budapeszcie”), a link nie ma współrzędnych. OpenStreetMap zna nazwy oryginalne
// („Halászbástya”) — AI zamienia jedne na drugie, potem szuka zwykły geokoder. Czysta część
// (bez bazy i klienta API): droga, tura i pamięć przychodzą z zewnątrz, w `place-name.ts`.

const INSTRUCTIONS = `Dostajesz nazwę miejsca (często przetłumaczoną na polski) i czasem adres lub miasto. Podaj zapytanie do wyszukiwarki OpenStreetMap: oficjalną nazwę miejsca w języku lokalnym (albo angielską, gdy lokalnej nie znasz), przecinek, miasto w języku lokalnym, np. „Halászbástya, Budapest”. Gdy nie wiesz, o jakie miejsce chodzi, zwróć null — nie zgaduj.`

const Answer = z.object({
  query: z
    .string()
    .nullable()
    .describe('np. „Halászbástya, Budapest”; null, gdy nie wiadomo, o jakie miejsce chodzi'),
})

/** Dlaczego nazwy miejsca nie ustalono: lokalny Claude osoby niepołączony (dopisek przy miejscu). */
export type PlaceSkip = 'local-unavailable'

/** Wynik: zapytanie do geokodera, nic (AI wyłączone, limit, błąd, nieznane miejsce) albo krok pominięty, bo lokalny Claude niepołączony. */
export type PlaceQuery = { query?: string; skipped?: PlaceSkip }

export type PlaceQueryDeps = {
  /** Droga dla osoby (wołana dopiero, gdy nazwy nie ma w pamięci). */
  gate: () => Promise<AiGate>
  run: (spec: TurnSpec) => Promise<TurnResult>
  /** Pamięć nazw wspólna dla obu dróg; błąd nie zostaje. */
  cache: (key: string, load: () => Promise<string | null>) => Promise<string | null>
  model: string
  worstRound?: UsageLike
}

/** Krok pominięty — nie zapamiętujemy, następne udostępnienie spróbuje od nowa. */
class Skipped extends Error {}

export async function placeQuery(
  place: { name: string; address?: string; near?: string },
  userId: string | null,
  deps: PlaceQueryDeps,
): Promise<PlaceQuery> {
  if (!place.name.trim()) return {}
  const text = [place.name, place.address, place.near && `okolica: ${place.near}`]
    .filter(Boolean)
    .join('\n')
    .slice(0, 500)
  try {
    const query = await deps.cache(text.toLowerCase(), async () => {
      const gate = await deps.gate()
      if ('closed' in gate) {
        if (gate.closed === 'local-unavailable') throw new Skipped()
        throw new Error(gate.closed)
      }
      let result: TurnResult
      try {
        result = await deps.run({
          kind: 'place',
          via: gate.via,
          userId,
          model: deps.model,
          effort: 'low',
          maxTokens: 1000,
          system: [{ text: INSTRUCTIONS }],
          message: [{ type: 'text', text }],
          output: Answer,
          worstRound: deps.worstRound,
          maxRetries: 1,
          timeoutMs: 20_000,
        })
      } catch (error) {
        // Rozłączenie albo limit subskrypcji w trakcie = niepołączony dla tej nazwy.
        if (localUnavailable(error)) throw new Skipped()
        throw error
      }
      if (result.stop === 'budget') throw new Error('limit AI')
      if (result.stop === 'refusal') return null
      const output = result.output as z.infer<typeof Answer> | null
      return output?.query?.trim().slice(0, 200) || null
    })
    return query ? { query } : {}
  } catch (error) {
    if (error instanceof Skipped) return { skipped: 'local-unavailable' }
    console.warn('[ai] nazwa miejsca', String(error))
    return {}
  }
}
