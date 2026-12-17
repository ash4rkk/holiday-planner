import 'server-only'
import type { AiKind, AiSource, UsageLike } from '@planer/core'
import { budgetAllows, MONTHLY_BUDGET_PLN } from '@/lib/ai/budget'
import { aiConfigured } from '@/lib/ai/client'
import { pathFor } from '@/lib/ai/local/setting'

// Jedno wejście przed turą AI dla czatu, importu i nazw miejsc: którą drogą (API albo lokalny
// Claude) i czy w ogóle można. Lokalny Claude ma tu jedną regułę (`pathFor` → `choosePath`);
// reszta to to, co trasy sprawdzały dotąd przy API: klucz i limit miesięczny.

export type AiClosed =
  /** Osoba ma włączonego lokalnego Claude, a ten jest niepołączony — nic nie idzie przez API. */
  | 'local-unavailable'
  /** Droga API bez klucza na serwerze. */
  | 'no-api'
  /** Droga API, a najgorszy koszt nie mieści się w limicie miesięcznym. */
  | 'budget'

export type AiGate = { via: AiSource } | { closed: AiClosed }

export async function openAi(input: {
  /** Imię profilu osoby; bez — API. */
  profile?: string
  kind: AiKind
  /** Jednorazowe „przez API”. */
  viaApi?: boolean
  /** Najgorszy koszt wywołania (tylko droga API); bez — limit sprawdza sama tura. */
  worst?: UsageLike
}): Promise<AiGate> {
  const path = await pathFor(input.profile, input.kind, input.viaApi)
  if (path === 'unavailable') return { closed: 'local-unavailable' }
  if (path === 'api') {
    if (!aiConfigured()) return { closed: 'no-api' }
    if (input.worst && !(await budgetAllows(input.worst))) return { closed: 'budget' }
  }
  return { via: path }
}

/** Odpowiedź trasy dla drogi API zamkniętej kluczem albo limitem. */
export function closedResponse(closed: Exclude<AiClosed, 'local-unavailable'>): Response {
  return closed === 'budget'
    ? Response.json(
        { error: `limit AI na ten miesiąc (${MONTHLY_BUDGET_PLN} zł) wyczerpany` },
        { status: 402 },
      )
    : Response.json({ error: 'AI nie jest skonfigurowane na serwerze' }, { status: 503 })
}
