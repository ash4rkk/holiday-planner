import { z } from 'zod'
import { bridgeDenied } from '@/lib/ai/local/config'
import type { BridgeEvent } from '@/lib/ai/local/protocol'
import { localQueue } from '@/lib/ai/local/queue'

const usage = z.object({
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_input_tokens: z.number().optional(),
  cache_creation_input_tokens: z.number().optional(),
})

const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), delta: z.string().max(100_000) }),
  z.object({ type: z.literal('status'), text: z.string().max(200) }),
  z.object({ type: z.literal('ping') }),
  z.object({
    type: z.literal('tool'),
    id: z.string().max(200),
    name: z.string().max(200),
    input: z.unknown(),
  }),
  z.object({
    type: z.literal('done'),
    text: z.string().max(400_000),
    output: z.unknown().optional(),
    sources: z
      .array(z.object({ url: z.string().max(2000), title: z.string().max(500) }))
      .max(50)
      .optional(),
    stop: z.enum(['end', 'refusal', 'max_tokens']).optional(),
    model: z.string().max(100).optional(),
    usage: usage.optional(),
  }),
  z.object({
    type: z.literal('error'),
    kind: z.enum(['limit', 'auth', 'other']),
    message: z.string().max(2000).optional(),
  }),
])

const body = z.object({ jobId: z.string().uuid(), event })

/** Zdarzenie zadania od lokalnego Claude; przy narzędziu odpowiedź niesie jego wynik. */
export async function POST(request: Request) {
  const denied = bridgeDenied(request)
  if (denied) return denied
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'złe zdarzenie' }, { status: 400 })
  const reply = await localQueue().event(parsed.data.jobId, parsed.data.event as BridgeEvent)
  return Response.json(reply, { status: reply.ok ? 200 : 410 })
}
