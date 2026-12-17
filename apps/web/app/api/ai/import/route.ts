import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { budgetAllows, MONTHLY_BUDGET_PLN, WORST_CASE } from '@/lib/ai/budget'
import { AI_MODEL, aiConfigured } from '@/lib/ai/client'
import { attachmentBlock } from '@/lib/ai/files'
import { type Extracted, importSpec, toDraft } from '@/lib/ai/import'
import { localClaudeConfigured } from '@/lib/ai/local/config'
import { LocalError } from '@/lib/ai/local/queue'
import { pathFor } from '@/lib/ai/local/setting'
import { type AiSource, runTurn, type TurnResult } from '@/lib/ai/runner'
import { nowInTrip } from '@/lib/ai/trip-data'
import { getCurrentUser } from '@/lib/auth/user'
import { resolvePlace } from '@/lib/maps-resolve'
import { getTrip } from '@/lib/trips'

export type { ImportDraft } from '@/lib/ai/import'

const body = z.object({
  tripId: z.string(),
  attachmentId: z.string(),
  /** Jednorazowo przez API, choć osoba ma włączonego lokalnego Claude („przez API” przy szkicu). */
  viaApi: z.boolean().optional(),
})

/**
 * Lokalny Claude włączony, ale go nie ma (albo odpadł w trakcie): telefon trzyma plik w kolejce
 * jako „czeka na lokalnego Claude” i ponawia po połączeniu — bez liczenia prób i bez API.
 */
const waitLocal = () =>
  Response.json({ error: 'lokalny Claude niepołączony', waitLocal: true }, { status: 503 })

const WAIT_LOCAL = new Set<LocalError['kind']>(['unavailable', 'disconnected', 'limit', 'auth'])

/** Zdjęcie albo PDF (już zapisany jako załącznik) → szkic karty do zatwierdzenia. */
export async function POST(request: Request) {
  const user = await getCurrentUser()
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'brak pliku' }, { status: 400 })
  const { tripId, attachmentId } = parsed.data
  const trip = await getTrip(tripId)
  if (!trip) return Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })
  const path = await pathFor(user.name, 'import', parsed.data.viaApi)
  if (path === 'unavailable') return waitLocal()
  const via: AiSource = path
  if (via === 'api' && !aiConfigured())
    return Response.json({ error: 'AI nie jest skonfigurowane na serwerze' }, { status: 503 })
  if (via === 'api' && !(await budgetAllows(WORST_CASE.import))) {
    return Response.json(
      { error: `limit AI na ten miesiąc (${MONTHLY_BUDGET_PLN} zł) wyczerpany` },
      { status: 402 },
    )
  }
  const file = await attachmentBlock(attachmentId, tripId)
  if ('error' in file) return Response.json({ error: file.error }, { status: 422 })

  let result: TurnResult<Extracted>
  try {
    result = await runTurn(
      importSpec({
        trip,
        file,
        now: nowInTrip(trip.timezone),
        userId: user.id,
        model: AI_MODEL,
        via,
      }),
      // Lokalny Claude też w limicie krótszym niż 100 s Cloudflare (API pilnuje `timeoutMs`).
      { signal: AbortSignal.timeout(90_000) },
    )
  } catch (error) {
    console.warn('[ai] import', String(error))
    // Lokalny Claude odpadł, wyczerpał limit subskrypcji albo się wylogował: plik czeka, tak jak
    // bez połączenia. Przekroczony czas i inne błędy idą jak przy API (próby liczy telefon).
    if (error instanceof LocalError && WAIT_LOCAL.has(error.kind)) return waitLocal()
    // Błąd trwały (plik za duży, za dużo stron, nieczytelny PDF): ponawianie nic nie da.
    if (
      error instanceof Anthropic.BadRequestError ||
      (error instanceof Anthropic.APIError && error.status === 413)
    )
      return Response.json(
        { error: 'AI nie przyjęło tego pliku (za duży albo za dużo stron)' },
        { status: 422 },
      )
    return Response.json({ error: 'AI nie odczytało pliku — spróbuj ponownie' }, { status: 502 })
  }
  const out = result.output
  if (result.stop === 'refusal' || !out) {
    return Response.json({ error: 'AI nie rozpoznało tego dokumentu' }, { status: 422 })
  }

  const draft = await toDraft(out, file.name, (text) => resolvePlace({ text }))
  // Znaczek „czym odczytano” tylko przy skonfigurowanym lokalnym Claude — inaczej to szum.
  return Response.json({ draft, ...(localClaudeConfigured() && { source: result.source }) })
}
