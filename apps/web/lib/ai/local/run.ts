import type { AiUsageSource, UsageLike } from '@planer/core'
import { z } from 'zod'
import type { AiKind, TurnHooks, TurnResult, TurnSpec } from '../runner'
import type { LocalQueue } from './queue'
import { localPrompt } from './transcript'

// Droga `local` wspólnego wejścia do AI: tura idzie jako zadanie do kolejki lokalnego Claude,
// a zdarzenia pośrednika (tekst, stan, narzędzia) trafiają do tych samych wywołań zwrotnych co
// przy API. Limitu miesięcznego tu nie sprawdzamy — subskrypcja nie kosztuje (zużycie z kosztem 0).
// Narzędzia planera dochodzą w zadaniu 04; teraz lokalny Claude odpowiada samym tekstem.

export type UsageEntry = {
  userId: string | null
  kind: AiKind
  model: string
  usage: UsageLike
  source: AiUsageSource
}

export type LocalDeps = {
  queue: LocalQueue
  record: (entry: UsageEntry) => Promise<unknown>
}

/** Rundy agenta na jedną rundę API: wyszukiwanie i wynik ze schematem to w SDK osobne tury. */
const TURNS_PER_ROUND = 4

/** Jedna tura przez lokalnego Claude. Błąd pośrednika (`LocalError`) rzuca dalej. */
export async function runLocalTurn<Out>(
  spec: TurnSpec<Out>,
  hooks: TurnHooks,
  deps: LocalDeps,
): Promise<TurnResult<Out>> {
  const outcome = await deps.queue.submit(
    {
      kind: spec.kind,
      model: spec.model,
      effort: spec.effort,
      system: spec.system.map((part) => part.text).join('\n\n'),
      tools: [],
      prompt: localPrompt(spec.history ?? [], spec.message),
      ...(spec.output && {
        outputSchema: z.toJSONSchema(spec.output, { target: 'draft-7' }) as Record<string, unknown>,
      }),
      maxTurns: (spec.maxRounds ?? 1) * TURNS_PER_ROUND,
    },
    {
      onText: hooks.onText,
      onStatus: hooks.onStatus,
      ...(hooks.onTool && { onTool: hooks.onTool as never }),
      signal: hooks.signal,
    },
  )
  // Każda odpowiedź zostaje w kosztach (z kosztem 0) — stąd licznik w ustawieniach AI.
  await deps.record({
    userId: spec.userId,
    kind: spec.kind,
    model: outcome.model ?? spec.model,
    usage: outcome.usage ?? { input_tokens: 0, output_tokens: 0 },
    source: 'local',
  })
  const parsed = spec.output?.safeParse(outcome.output)
  return {
    text: outcome.text,
    output: parsed?.success ? parsed.data : null,
    sources: outcome.sources,
    stop: outcome.stop,
    source: 'local',
  }
}
