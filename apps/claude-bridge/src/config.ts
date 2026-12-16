// Konfiguracja pośrednika z env (`apps/claude-bridge/.env`, wzór w `.env.example`).

export type Config = {
  /** Adres planera bez ukośnika na końcu. */
  url: string
  secret: string
  /** Token serwisowy Cloudflare Access; lokalnie (bez Access) puste. */
  accessId?: string
  accessSecret?: string
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config | { error: string } {
  const url = env.PLANER_URL?.trim().replace(/\/+$/, '')
  const secret = env.LOCAL_CLAUDE_SECRET?.trim()
  if (!url || !/^https?:\/\//.test(url)) return { error: 'brak PLANER_URL (np. https://planer…)' }
  if (!secret) return { error: 'brak LOCAL_CLAUDE_SECRET (ten sam co na serwerze)' }
  const accessId = env.CF_ACCESS_CLIENT_ID?.trim() || undefined
  const accessSecret = env.CF_ACCESS_CLIENT_SECRET?.trim() || undefined
  if (Boolean(accessId) !== Boolean(accessSecret))
    return { error: 'token Access wymaga obu: CF_ACCESS_CLIENT_ID i CF_ACCESS_CLIENT_SECRET' }
  return { url, secret, accessId, accessSecret }
}
