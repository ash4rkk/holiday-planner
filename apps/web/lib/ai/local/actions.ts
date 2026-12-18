'use server'

import { getCurrentUser } from '@/lib/auth/user'
import { type LocalClaudeStatus, localClaudeStatus, setLocalClaudeEnabled } from './setting'

/** Przełącznik „lokalny Claude” osoby (zapis na serwerze, dla jej profilu); stan po zapisie. */
export async function saveLocalClaude(enabled: boolean): Promise<LocalClaudeStatus> {
  const user = await getCurrentUser()
  const status = await localClaudeStatus(user.name)
  if (!status.configured) return status
  await setLocalClaudeEnabled(user.name, enabled === true)
  return { ...status, enabled: enabled === true }
}
