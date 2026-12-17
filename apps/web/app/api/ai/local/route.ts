import { localClaudeStatus } from '@/lib/ai/local/setting'
import { getCurrentUser } from '@/lib/auth/user'

/** Stan lokalnego Claude dla zalogowanej osoby: skonfigurowany, połączony, włączony. */
export async function GET() {
  const user = await getCurrentUser()
  return Response.json(await localClaudeStatus(user.name), {
    headers: { 'cache-control': 'no-store' },
  })
}
