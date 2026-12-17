import 'server-only'
import type Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { UsageLike } from '@planer/core'
import type { z } from 'zod'
import { budgetAllows, recordUsage } from '@/lib/ai/budget'
import { anthropic, fallback } from '@/lib/ai/client'
import { localQueue } from '@/lib/ai/local/queue'
import { runLocalTurn } from '@/lib/ai/local/run'

// Wspólne wejście do AI: czat, import i nazwy miejsc wykonują tu jedną turę. Droga `api` to pętla
// rund Messages API (limit przed każdą rundą, `pause_turn`, odmowa, ucięcie, cache, zużycie).
// Droga `local` (lokalny Claude, `lib/ai/local/`) dostaje to samo i oddaje te same zdarzenia.

export type AiKind = 'chat' | 'import' | 'place'
export type AiSource = 'api' | 'local'
export type Param = Anthropic.Beta.BetaMessageParam
export type UserBlock = Anthropic.Beta.BetaContentBlockParam
export type FileBlock = Anthropic.Beta.BetaImageBlockParam | Anthropic.Beta.BetaRequestDocumentBlock

/** Wynik narzędzia w kształcie bloku `tool_result` z Messages API (bez `tool_use_id`). */
export type ToolResult = {
  content: string | (Anthropic.Beta.BetaTextBlockParam | FileBlock)[]
  isError?: boolean
}

export type ToolCall = { id: string; name: string; input: unknown }

/** Jak skończyła się tura: `budget` — limit miesięczny przed kolejną rundą, `rounds` — ostatnia runda na narzędziu. */
export type StopReason = 'end' | 'refusal' | 'max_tokens' | 'budget' | 'rounds'

export type TurnSpec<Out = unknown> = {
  kind: AiKind
  /** Którą drogą (wybór w `pathFor`); bez — API. */
  via?: AiSource
  /** Kto pyta (koszt AI); `null` — wywołanie bez osoby. */
  userId: string | null
  model: string
  effort: 'low' | 'medium'
  maxTokens: number
  /** Części promptu systemowego; `cache` — punkt cache promptu po tej części. */
  system: { text: string; cache?: boolean }[]
  /** Narzędzia API (z wyszukiwaniem w sieci, które wykonuje samo API). */
  tools?: readonly Anthropic.Beta.BetaToolUnion[]
  /** Wcześniejsze wiadomości rozmowy (tekst, bez bloków rozumowania). */
  history?: Param[]
  /** Bieżące pytanie: tekst albo bloki (plik + tekst). */
  message: UserBlock[]
  /** Schemat ustrukturyzowanego wyniku. */
  output?: z.ZodType<Out>
  maxRounds?: number
  /** Cache całej rozmowy (kolejne rundy i pytania czytają historię z cache). */
  cacheConversation?: boolean
  /** Najgorszy koszt jednej rundy; bez niego limitu nie sprawdzamy. */
  worstRound?: UsageLike
  /** Szacunek wejścia pierwszej rundy w tokenach (dłuższa historia = drożej). */
  inputEstimate?: number
  /** Zapas na wynik narzędzia w następnej rundzie (szacunek wejścia). */
  toolResultTokens?: number
  /** Ponowienia SDK; `timeoutMs` — limit czasu całej tury. */
  maxRetries?: number
  timeoutMs?: number
}

export type TurnHooks = {
  onText?: (delta: string) => void
  onStatus?: (text: string) => void
  onTool?: (call: ToolCall) => Promise<ToolResult>
  signal?: AbortSignal
}

export type TurnResult<Out = unknown> = {
  text: string
  output: Out | null
  sources: { url: string; title: string }[]
  stop: StopReason
  source: AiSource
}

/** Droga `api`: pętla rund Messages API. Błąd (sieć, przerwanie, API) rzuca dalej — zużycie już zapisane. */
export async function runApiTurn<Out>(
  spec: TurnSpec<Out>,
  hooks: TurnHooks = {},
): Promise<TurnResult<Out>> {
  const { kind, userId } = spec
  const maxRounds = spec.maxRounds ?? 1
  const signals = [hooks.signal, spec.timeoutMs ? AbortSignal.timeout(spec.timeoutMs) : undefined]
  const signal = AbortSignal.any(signals.filter((s): s is AbortSignal => Boolean(s)))
  const format = spec.output ? betaZodOutputFormat(spec.output) : undefined
  const turn: Param[] = [{ role: 'user', content: spec.message }]
  const sources = new Map<string, string>()
  let text = ''
  let output: Out | null = null
  let stop: StopReason = 'end'
  let inputEstimate = spec.inputEstimate ?? 0
  let current: ReturnType<ReturnType<typeof anthropic>['beta']['messages']['stream']> | undefined
  const emit = (delta: string) => {
    text += delta
    hooks.onText?.(delta)
  }
  try {
    for (let round = 0; round < maxRounds; round++) {
      // Każda runda tylko, gdy w limicie mieści się jej najgorszy koszt.
      if (spec.worstRound) {
        const worst = {
          ...spec.worstRound,
          input_tokens: Math.max(spec.worstRound.input_tokens, inputEstimate),
        }
        if (!(await budgetAllows(worst, spec.model))) {
          stop = 'budget'
          break
        }
      }
      // Strumień zamiast parse: po przerwaniu zostaje usage tego, co przyszło (też kosztuje).
      const s = anthropic().beta.messages.stream(
        {
          model: spec.model,
          max_tokens: spec.maxTokens,
          ...fallback(),
          output_config: { effort: spec.effort, ...(format && { format }) },
          ...(spec.cacheConversation && { cache_control: { type: 'ephemeral' as const } }),
          system: spec.system.map((part) => ({
            type: 'text' as const,
            text: part.text,
            ...(part.cache && { cache_control: { type: 'ephemeral' as const } }),
          })),
          ...(spec.tools && { tools: [...spec.tools] }),
          messages: [...(spec.history ?? []), ...turn],
        },
        { signal, ...(spec.maxRetries !== undefined && { maxRetries: spec.maxRetries }) },
      )
      current = s
      s.on('text', emit)
      const msg = await s.finalMessage()
      current = undefined
      await recordUsage({ userId, kind, model: msg.model, usage: msg.usage })
      inputEstimate =
        msg.usage.input_tokens +
        (msg.usage.cache_read_input_tokens ?? 0) +
        (msg.usage.cache_creation_input_tokens ?? 0) +
        msg.usage.output_tokens +
        (spec.toolResultTokens ?? 0)
      for (const block of msg.content) {
        if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
          for (const r of block.content) sources.set(r.url, r.title)
        }
      }
      if (format) output = (msg as { parsed_output?: Out | null }).parsed_output ?? null
      turn.push({ role: 'assistant', content: msg.content as UserBlock[] })

      if (msg.stop_reason === 'pause_turn') continue // długie wyszukiwanie — ta sama tura dalej
      if (msg.stop_reason === 'refusal') {
        stop = 'refusal'
        break
      }
      if (msg.stop_reason !== 'tool_use') {
        if (msg.stop_reason === 'max_tokens') stop = 'max_tokens'
        break
      }
      const calls = msg.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use',
      )
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
      for (const call of calls) {
        const result = hooks.onTool
          ? await hooks.onTool({ id: call.id, name: call.name, input: call.input })
          : { content: 'narzędzie niedostępne', isError: true }
        results.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: result.content,
          ...(result.isError && { is_error: true }),
        })
      }
      turn.push({ role: 'user', content: results })
      // Ostatnia runda skończyła się na narzędziu: podsumowania już nie będzie.
      if (round === maxRounds - 1) {
        stop = 'rounds'
        break
      }
      if (text && !text.endsWith('\n')) emit('\n\n')
    }
  } catch (error) {
    // Przerwana runda też kosztuje: zużycie z tego, co już przyszło.
    const partial = current?.currentMessage
    if (partial)
      await recordUsage({ userId, kind, model: partial.model, usage: partial.usage }).catch(
        () => {},
      )
    throw error
  }
  return {
    text,
    output,
    sources: [...sources].map(([url, title]) => ({ url, title })),
    stop,
    source: 'api',
  }
}

/** Jedna tura AI wybraną drogą. */
export async function runTurn<Out>(
  spec: TurnSpec<Out>,
  hooks: TurnHooks = {},
): Promise<TurnResult<Out>> {
  if (spec.via === 'local')
    return runLocalTurn(spec, hooks, { queue: localQueue(), record: recordUsage })
  return runApiTurn(spec, hooks)
}
