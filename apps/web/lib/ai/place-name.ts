import 'server-only'
import { WORST_CASE } from '@/lib/ai/budget'
import { AI_MODEL_SMALL, aiConfigured } from '@/lib/ai/client'
import { openAi } from '@/lib/ai/gate'
import { localClaudeConfigured } from '@/lib/ai/local/config'
import { type PlaceQuery, placeQuery } from '@/lib/ai/place-query'
import { runTurn } from '@/lib/ai/runner'
import { memoCache } from '@/lib/memo-cache'

const cache = memoCache<string | null>(30 * 24 * 60 * 60_000)

/** Kto pyta: `userId` — koszt AI, `profile` — imię profilu (droga: API albo lokalny Claude). */
export type PlaceAsker = { userId: string | null; profile?: string }

/**
 * Oryginalna nazwa miejsca z miastem do geokodowania drogą wybraną dla osoby. Bez zapytania przy
 * wyłączonym AI, limicie, błędzie i nieznanym miejscu; `skipped`, gdy osoba ma włączonego
 * lokalnego Claude, a ten jest niepołączony (nic nie idzie wtedy przez API). Wynik w pamięci na
 * 30 dni, wspólny dla obu dróg — to samo miejsce kosztuje raz.
 */
export async function originalPlaceQuery(
  place: { name: string; address?: string; near?: string },
  asker: PlaceAsker,
): Promise<PlaceQuery> {
  if (!aiConfigured() && !localClaudeConfigured()) return {}
  return placeQuery(place, asker.userId, {
    // Limit miesięczny sprawdza sama tura (`worstRound`) — wynik `budget` to „nic”.
    gate: () => openAi({ profile: asker.profile, kind: 'place' }),
    run: (spec) => runTurn(spec),
    cache,
    model: AI_MODEL_SMALL,
    worstRound: WORST_CASE.place,
  })
}
