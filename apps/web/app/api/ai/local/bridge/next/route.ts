import { bridgeDenied } from '@/lib/ai/local/config'
import { localQueue, POLL_MS } from '@/lib/ai/local/queue'

/** Długie zapytanie lokalnego Claude o zadanie: zadanie (200) albo nic po ok. 25 s (204). */
export async function GET(request: Request) {
  const denied = bridgeDenied(request)
  if (denied) return denied
  const job = await localQueue().next(POLL_MS, request.signal)
  if (!job) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
  return Response.json(job, { headers: { 'cache-control': 'no-store' } })
}
