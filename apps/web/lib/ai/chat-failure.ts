import Anthropic from '@anthropic-ai/sdk'
import { LocalError } from './local/queue'

// Co czat pokazuje, gdy tura się nie udała. Błąd lokalnego Claude (niepołączony, rozłączony,
// limit subskrypcji, logowanie) proponuje jednorazowe „ponów przez API” — nic nie idzie przez
// płatne API bez decyzji osoby.

const LOCAL_ERRORS: Record<Exclude<LocalError['kind'], 'aborted'>, string> = {
  unavailable: 'lokalny Claude niepołączony',
  disconnected: 'lokalny Claude się rozłączył',
  limit: 'lokalny Claude: wyczerpany limit subskrypcji',
  auth: 'lokalny Claude: trzeba zalogować się na komputerze (claude login)',
  other: 'lokalny Claude nie odpowiedział',
}

export type ChatFailure = { message: string; viaApi: boolean }

/** Komunikat dla osoby zamiast surowego błędu API albo pośrednika. */
export function chatFailure(error: unknown, stopped: boolean): ChatFailure {
  if (stopped) return { message: 'przerwano', viaApi: false }
  if (error instanceof LocalError)
    return error.kind === 'aborted'
      ? { message: 'przerwano', viaApi: false }
      : { message: LOCAL_ERRORS[error.kind], viaApi: true }
  return { message: apiMessage(error), viaApi: false }
}

function apiMessage(error: unknown): string {
  if (error instanceof Anthropic.RateLimitError)
    return 'AI ma teraz za dużo pytań — spróbuj za chwilę'
  if (error instanceof Anthropic.APIConnectionError)
    return 'brak połączenia z AI — spróbuj ponownie'
  if (error instanceof Anthropic.APIError && (error.status === 529 || (error.status ?? 0) >= 500))
    return 'AI jest przeciążone — spróbuj za chwilę'
  return 'AI nie odpowiedziało — spróbuj ponownie'
}

/**
 * Koniec tury czatu: co zapisać jako odpowiedź, a co pokazać jako błąd. Gdy coś już przyszło
 * (tekst albo propozycje), zostaje w zapisanej odpowiedzi z dopiskiem o błędzie; gdy nic — sam błąd.
 * `failure` przy zapisie tylko wtedy, gdy czat ma zaproponować „ponów przez API”.
 */
export function answerEnd(input: {
  answer: string
  /** Ile propozycji kart i zmian przyszło. */
  proposals: number
  failure?: unknown
  stopped?: boolean
}): { error: ChatFailure } | { save: string; failure?: ChatFailure } {
  const failed =
    input.failure === undefined ? undefined : chatFailure(input.failure, Boolean(input.stopped))
  const answer = input.answer.trim()
  if (failed && !answer && !input.proposals) return { error: failed }
  const text = (answer || '(brak odpowiedzi)') + (failed ? `\n\n_(${failed.message})_` : '')
  return { save: text, ...(failed?.viaApi && { failure: failed }) }
}
