import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { WORST_CASE } from '@/lib/ai/budget'
import { AI_MODEL } from '@/lib/ai/client'
import { attachmentBlock } from '@/lib/ai/files'
import { closedResponse, openAi } from '@/lib/ai/gate'
import { type Extracted, importSpec, toDraft } from '@/lib/ai/import'
import { localClaudeConfigured } from '@/lib/ai/local/config'
import { localUnavailable } from '@/lib/ai/local/queue'
import { runTurn, type TurnResult } from '@/lib/ai/runner'
import { nowInTrip } from '@/lib/ai/trip-data'
import { getCurrentUser } from '@/lib/auth/user'
import { resolvePlace } from '@/lib/maps-resolve'
import { getTrip } from '@/lib/trips'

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

/** Zdjęcie albo PDF (już zapisany jako załącznik) → szkic karty do zatwierdzenia. */
export async function POST(request: Request) {
  const user = await getCurrentUser()
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'brak pliku' }, { status: 400 })
  const { tripId, attachmentId } = parsed.data
  const trip = await getTrip(tripId)
  if (!trip) return Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })
  const gate = await openAi({
    profile: user.name,
    kind: 'import',
    viaApi: parsed.data.viaApi,
    worst: WORST_CASE.import,
  })
  if ('closed' in gate)
    return gate.closed === 'local-unavailable' ? waitLocal() : closedResponse(gate.closed)
  const { via } = gate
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
    )
  } catch (error) {
    console.warn('[ai] import', String(error))
    // Lokalny Claude odpadł, wyczerpał limit subskrypcji albo się wylogował: plik czeka, tak jak
    // bez połączenia. Przekroczony czas i inne błędy idą jak przy API (próby liczy telefon).
    if (localUnavailable(error)) return waitLocal()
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
