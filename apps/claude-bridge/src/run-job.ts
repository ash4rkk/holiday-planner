import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createSdkMcpServer,
  query,
  type SDKMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk'
import { log } from './log'
import { jobOptions, SERVER } from './options'
import type { Planer } from './planer'
import type { BridgeErrorKind, BridgeEvent, BridgeReply, LocalJob, LocalUsage } from './protocol'
import { planerTools } from './tools'

// Jedno zadanie planera w Agent SDK: zdarzenia (tekst, narzędzia, wynik) wracają na serwer w tej
// samej kolejności, w jakiej przyszły. Przerwanie osoby przychodzi jako `aborted` w odpowiedzi.

const PING_MS = 15_000
/** Tekst zbieramy chwilę, żeby nie wysyłać zapytania na każde słowo. */
const TEXT_FLUSH_MS = 150

/** Rodzaj błędu z komunikatu SDK (limit subskrypcji, logowanie, reszta). */
export function errorKind(error: string | undefined): BridgeErrorKind {
  if (error === 'rate_limit' || error === 'billing_error') return 'limit'
  if (
    error === 'authentication_failed' ||
    error === 'oauth_org_not_allowed' ||
    error === 'account_on_hold' ||
    error === 'verification_required'
  )
    return 'auth'
  return 'other'
}

const STATUS: Record<string, string> = {
  WebSearch: 'szukam w sieci…',
  WebFetch: 'czytam stronę…',
}

/** Źródła z wyniku WebSearch (`tool_use_result`), jeśli SDK je podało. */
export function searchSources(result: unknown): { url: string; title: string }[] {
  const results = (result as { results?: unknown })?.results
  if (!Array.isArray(results)) return []
  return results.flatMap((r) =>
    Array.isArray((r as { content?: unknown })?.content)
      ? (r as { content: { url?: unknown; title?: unknown }[] }).content
          .filter((c) => typeof c.url === 'string')
          .map((c) => ({ url: c.url as string, title: String(c.title ?? c.url) }))
      : [],
  )
}

export async function runJob(job: LocalJob, planer: Planer, abort: AbortController) {
  const started = Date.now()
  log.info(`▸ ${log.kind(job.kind)} · ${job.model} · ${job.effort}`)
  const cwd = await mkdtemp(join(tmpdir(), 'planer-claude-'))

  // Kolejka wysyłki: zdarzenia idą po kolei; `aborted` w odpowiedzi przerywa zadanie.
  let chain: Promise<unknown> = Promise.resolve()
  const send = (event: BridgeEvent): Promise<BridgeReply | undefined> => {
    const next = chain.then(async () => {
      if (abort.signal.aborted) return undefined
      const reply = await planer.event(job.id, event)
      if (!reply.ok) abort.abort()
      return reply
    })
    chain = next.catch(() => {})
    return next
  }
  let buffer = ''
  let flushTimer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(flushTimer)
    flushTimer = undefined
    if (!buffer) return
    const delta = buffer
    buffer = ''
    void send({ type: 'text', delta })
  }
  let text = ''
  const say = (delta: string) => {
    text += delta
    buffer += delta
    flushTimer ??= setTimeout(flush, TEXT_FLUSH_MS)
  }

  let toolCount = 0
  const server = createSdkMcpServer({
    name: SERVER,
    // Odczyt pliku i geokodowanie propozycji trwają na serwerze — bez krótkiego limitu.
    timeout: 120_000,
    tools: planerTools(job.tools, async (name, input) => {
      flush()
      const reply = await send({ type: 'tool', id: `t${++toolCount}`, name, input }).catch(
        () => undefined,
      )
      if (!reply?.ok) return { content: 'przerwano', isError: true }
      return reply.result ?? { content: '' }
    }),
  })

  async function* prompt(): AsyncGenerator<SDKUserMessage> {
    yield {
      type: 'user',
      message: { role: 'user', content: job.prompt as SDKUserMessage['message']['content'] },
      parent_tool_use_id: null,
    }
  }

  const ping = setInterval(() => void send({ type: 'ping' }), PING_MS)
  const sources = new Map<string, string>()
  let failure: BridgeErrorKind | undefined
  let failureText: string | undefined
  let finished = false
  let wroteInMessage = false
  try {
    const stream = query({
      prompt: prompt(),
      options: jobOptions(job, { cwd, abortController: abort, server }),
    })
    for await (const message of stream as AsyncIterable<SDKMessage>) {
      if (message.type === 'stream_event') {
        if (message.parent_tool_use_id) continue
        const event = message.event
        // Nowa wiadomość po narzędziu: akapit przerwy, jak przy API.
        if (event.type === 'message_start') {
          if (wroteInMessage && text && !text.endsWith('\n')) say('\n\n')
          wroteInMessage = false
        }
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          wroteInMessage = true
          say(event.delta.text)
        }
        if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
          const status = STATUS[event.content_block.name]
          if (status) {
            flush()
            void send({ type: 'status', text: status })
          }
        }
        continue
      }
      if (message.type === 'assistant' && message.error) {
        failure = errorKind(message.error)
        failureText = message.error
        continue
      }
      if (message.type === 'rate_limit_event' && message.rate_limit_info.status === 'rejected') {
        failure = 'limit'
        failureText = message.rate_limit_info.rateLimitType
        continue
      }
      if (message.type === 'user' && message.tool_use_result) {
        for (const s of searchSources(message.tool_use_result)) sources.set(s.url, s.title)
        continue
      }
      if (message.type === 'result') {
        flush()
        if (message.subtype === 'success' && !failure) {
          const usage = message.usage as LocalUsage
          await send({
            type: 'done',
            text,
            output: message.structured_output ?? null,
            sources: [...sources].map(([url, title]) => ({ url, title })).slice(0, 20),
            stop:
              message.stop_reason === 'refusal'
                ? 'refusal'
                : message.stop_reason === 'max_tokens'
                  ? 'max_tokens'
                  : 'end',
            model: Object.keys(message.modelUsage ?? {})[0] ?? job.model,
            usage: {
              input_tokens: usage?.input_tokens ?? 0,
              output_tokens: usage?.output_tokens ?? 0,
              cache_read_input_tokens: usage?.cache_read_input_tokens ?? 0,
              cache_creation_input_tokens: usage?.cache_creation_input_tokens ?? 0,
            },
          })
          finished = true
        } else if (message.subtype === 'error_max_turns' && !failure) {
          // Za dużo rund: to, co już jest, zostaje jako odpowiedź ucięta.
          await send({ type: 'done', text, stop: 'max_tokens', model: job.model })
          finished = true
        } else {
          failure ??= 'other'
          failureText ??= 'errors' in message ? message.errors.join('; ') : message.subtype
        }
      }
    }
  } catch (error) {
    if (!abort.signal.aborted) {
      failure ??= 'other'
      failureText ??= String(error)
    }
  } finally {
    clearInterval(ping)
    flush()
  }
  if (!finished && !abort.signal.aborted)
    await send({
      type: 'error',
      kind: failure ?? 'other',
      ...(failureText && { message: failureText.slice(0, 2000) }),
    }).catch(() => {})
  await chain
  await rm(cwd, { recursive: true, force: true }).catch(() => {})
  const seconds = Math.round((Date.now() - started) / 1000)
  if (abort.signal.aborted) log.info(`■ ${log.kind(job.kind)} przerwany · ${seconds} s`)
  else if (finished) log.info(`✓ ${log.kind(job.kind)} · ${seconds} s`)
  else log.warn(`${log.kind(job.kind)}: ${failure}${failureText ? ` (${failureText})` : ''}`)
}
