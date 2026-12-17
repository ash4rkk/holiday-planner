import { z } from 'zod'
import type { UsageEntry } from '../budget'
import type { ToolResult, TurnHooks, TurnResult, TurnSpec } from '../runner'
import type { BridgeToolResult, LocalTool, PromptBlock } from './protocol'
import type { LocalQueue } from './queue'
import { localPrompt } from './transcript'

// Droga `local` wspólnego wejścia do AI: tura idzie jako zadanie do kolejki lokalnego Claude,
// a zdarzenia pośrednika (tekst, stan, narzędzia) trafiają do tych samych wywołań zwrotnych co
// przy API. Limitu miesięcznego tu nie sprawdzamy — subskrypcja nie kosztuje (zużycie z kosztem 0).
// Narzędzia planera idą w zadaniu jako JSON Schema; każde wywołanie wraca tu i obsługuje je to samo
// `onTool` co przy API, więc zmiany zostają propozycjami. Wyszukiwanie w sieci (narzędzie serwerowe
// API) zastępują wbudowane WebSearch i WebFetch pośrednika.

export type LocalDeps = {
  queue: LocalQueue
  record: (entry: UsageEntry) => Promise<unknown>
}

/** Rundy agenta na jedną rundę API: wyszukiwanie i wynik ze schematem to w SDK osobne tury. */
const TURNS_PER_ROUND = 4

/** Narzędzia planera dla pośrednika: tylko własne (ze schematem), bez narzędzi serwerowych API. */
export function localTools(tools: TurnSpec['tools']): LocalTool[] {
  return (tools ?? []).flatMap((tool) =>
    'input_schema' in tool
      ? [
          {
            name: tool.name,
            description: tool.description ?? '',
            input_schema: tool.input_schema as Record<string, unknown>,
          },
        ]
      : [],
  )
}

/** Wynik narzędzia (blok `tool_result` z Messages API) → wynik dla pośrednika (tekst, zdjęcie, PDF). */
export function bridgeResult(result: ToolResult): BridgeToolResult {
  const content =
    typeof result.content === 'string'
      ? result.content
      : result.content.flatMap((block): PromptBlock[] => {
          if (block.type === 'text') return [{ type: 'text', text: block.text }]
          if (block.type === 'image' && block.source.type === 'base64')
            return [{ type: 'image', source: { ...block.source } }]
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
        })
  return { content, ...(result.isError && { isError: true }) }
}

/** Jedna tura przez lokalnego Claude. Błąd pośrednika (`LocalError`) rzuca dalej. */
export async function runLocalTurn<Out>(
  spec: TurnSpec<Out>,
  hooks: TurnHooks,
  deps: LocalDeps,
): Promise<TurnResult<Out>> {
  // Ten sam limit czasu tury co przy API (np. nazwa miejsca 20 s): po nim zadanie jest przerwane,
  // a pośrednik dowiaduje się o tym przy następnym zdarzeniu.
  const timeout = new AbortController()
  const timer = spec.timeoutMs ? setTimeout(() => timeout.abort(), spec.timeoutMs) : undefined
  const signal = AbortSignal.any([timeout.signal, ...(hooks.signal ? [hooks.signal] : [])])
  const outcome = await deps.queue
    .submit(
      {
        kind: spec.kind,
        model: spec.model,
        effort: spec.effort,
        system: spec.system.map((part) => part.text).join('\n\n'),
        tools: localTools(spec.tools),
        prompt: localPrompt(spec.history ?? [], spec.message),
        ...(spec.output && {
          outputSchema: z.toJSONSchema(spec.output, { target: 'draft-7' }) as Record<
            string,
            unknown
          >,
        }),
        maxTurns: (spec.maxRounds ?? 1) * TURNS_PER_ROUND,
      },
      {
        onText: hooks.onText,
        onStatus: hooks.onStatus,
        ...(hooks.onTool && {
          onTool: async (call) =>
            bridgeResult(await (hooks.onTool as NonNullable<TurnHooks['onTool']>)(call)),
        }),
        signal,
      },
    )
    .finally(() => clearTimeout(timer))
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
