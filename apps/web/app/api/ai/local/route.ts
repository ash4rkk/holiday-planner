import { z } from 'zod'
import { localClaudeStatus, setLocalClaudeEnabled } from '@/lib/ai/local/setting'
import { getCurrentUser } from '@/lib/auth/user'

/** Stan lokalnego Claude dla zalogowanej osoby: skonfigurowany, połączony, włączony. */
export async function GET() {
  const user = await getCurrentUser()
  return Response.json(await localClaudeStatus(user.name), {
    headers: { 'cache-control': 'no-store' },
  })
}

const body = z.object({ enabled: z.boolean() })

/** Przełącznik „lokalny Claude” osoby (zapis na serwerze, dla jej profilu). */
export async function POST(request: Request) {
  const user = await getCurrentUser()
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'złe dane' }, { status: 400 })
  const status = await localClaudeStatus(user.name)
  if (!status.configured) return Response.json({ error: 'brak lokalnego Claude' }, { status: 404 })
  await setLocalClaudeEnabled(user.name, parsed.data.enabled)
  return Response.json({ ...status, enabled: parsed.data.enabled })
}
