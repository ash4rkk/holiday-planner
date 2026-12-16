import { createHash, timingSafeEqual } from 'node:crypto'
import { SECRET_HEADER } from './protocol'

// Lokalny Claude jest włączony na serwerze tylko z sekretem `LOCAL_CLAUDE_SECRET`. Bez niego planer
// działa jak bez tej funkcji: AI zawsze przez API, przełącznika i kropki nie widać.

export function localClaudeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.LOCAL_CLAUDE_SECRET?.trim())
}

const digest = (value: string) => createHash('sha256').update(value).digest()

/** Sekret z nagłówka pośrednika, porównany w stałym czasie (skróty mają równą długość). */
export function secretMatches(given: string | null, env: NodeJS.ProcessEnv = process.env): boolean {
  const secret = env.LOCAL_CLAUDE_SECRET?.trim()
  if (!secret || !given) return false
  return timingSafeEqual(digest(given), digest(secret))
}

/** Odmowa dla zapytania pośrednika bez właściwego sekretu; `undefined` — można wpuścić. */
export function bridgeDenied(request: Request): Response | undefined {
  if (!localClaudeConfigured()) return new Response(null, { status: 404 })
  if (!secretMatches(request.headers.get(SECRET_HEADER)))
    return Response.json({ error: 'zły sekret' }, { status: 401 })
  return undefined
}
