import 'server-only'
import { appSettings, eq, getDb } from '@planer/core/db'
import type { AiKind } from '@/lib/ai/runner'
import { type AiPath, choosePath } from '../path'
import { localClaudeConfigured } from './config'
import { localQueue } from './queue'

// Przełącznik „lokalny Claude” na profil: jeden klucz w `app_settings`, mapa imię → włączony.
// Na serwerze, nie w przeglądarce — działa tak samo na telefonie, komputerze i w zadaniach w tle.

const KEY = 'local-claude'

async function readMap(): Promise<Record<string, boolean>> {
  const [row] = await getDb()
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, KEY))
  const value = row?.value
  return value && typeof value === 'object' ? (value as Record<string, boolean>) : {}
}

export async function localClaudeEnabled(profile: string): Promise<boolean> {
  return (await readMap().catch(() => ({}) as Record<string, boolean>))[profile] === true
}

export async function setLocalClaudeEnabled(profile: string, enabled: boolean): Promise<void> {
  const value = { ...(await readMap()), [profile]: enabled }
  await getDb()
    .insert(appSettings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } })
}

/** Stan dla interfejsu: czy funkcja jest, czy pośrednik połączony, czy osoba ją włączyła. */
export async function localClaudeStatus(profile: string) {
  const configured = localClaudeConfigured()
  return {
    configured,
    connected: configured && localQueue().connected(),
    enabled: configured && (await localClaudeEnabled(profile)),
  }
}

/** Droga AI dla osoby (po imieniu profilu); bez osoby — API. */
export async function pathFor(
  profile: string | undefined,
  kind: AiKind,
  viaApi = false,
): Promise<AiPath> {
  const configured = localClaudeConfigured()
  if (!configured || !profile) return 'api'
  return choosePath({
    configured,
    enabled: await localClaudeEnabled(profile),
    connected: localQueue().connected(),
    kind,
    viaApi,
  })
}
