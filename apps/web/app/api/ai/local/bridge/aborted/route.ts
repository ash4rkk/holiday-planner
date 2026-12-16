import { z } from 'zod'
import { bridgeDenied } from '@/lib/ai/local/config'
import { localQueue } from '@/lib/ai/local/queue'

const body = z.object({ ids: z.array(z.string().max(64)).max(10) })

/** Które z trwających u pośrednika zadań już nie trwają (osoba przerwała) — pośrednik je zatrzyma. */
export async function POST(request: Request) {
  const denied = bridgeDenied(request)
  if (denied) return denied
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'złe dane' }, { status: 400 })
  return Response.json({ aborted: localQueue().aborted(parsed.data.ids) })
}
