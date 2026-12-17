import type { AiKind } from '@planer/core'

// Którą drogą idzie tura AI. Jedyna reguła lokalnego Claude w wyborze: przy włączonym przełączniku
// i braku połączenia nic nie idzie po cichu przez płatne API — chyba że osoba wprost wybrała
// „przez API” (jednorazowo). Usunięcie lokalnego Claude = `api` zawsze.

export type AiPath = 'api' | 'local' | 'unavailable'

export function choosePath(input: {
  /** Czy lokalny Claude jest skonfigurowany na serwerze (`LOCAL_CLAUDE_SECRET`). */
  configured: boolean
  /** Przełącznik „lokalny Claude” osoby. */
  enabled: boolean
  /** Czy pośrednik jest teraz połączony. */
  connected: boolean
  kind: AiKind
  /** Jednorazowe „przez API” (ponowienie albo import „przez API”). */
  viaApi?: boolean
}): AiPath {
  if (!input.configured || !input.enabled || input.viaApi) return 'api'
  return input.connected ? 'local' : 'unavailable'
}
