// Co kolejka importu w telefonie robi z odpowiedzią `/api/ai/import` (czysta decyzja, bez sieci).

/** Tyle razy serwer może nie odczytać pliku, zanim zadanie odpadnie (każda próba kosztuje). */
export const MAX_ATTEMPTS = 3

export type ImportReply =
  | { kind: 'draft' }
  /** Lokalny Claude włączony, ale niepołączony: plik czeka, próby się nie liczą. */
  | { kind: 'wait-local' }
  | { kind: 'permanent'; error: string }
  /** Ponowienie później; `attempts` — nowa liczba prób do zapisania (bez niej się nie liczy). */
  | { kind: 'retry'; attempts?: number }

export function importReply(
  status: number,
  body: { error?: string; waitLocal?: boolean; draft?: unknown },
  attempts: number,
): ImportReply {
  if (status >= 200 && status < 300) return { kind: 'draft' }
  if (body.waitLocal) return { kind: 'wait-local' }
  const error = body.error ?? 'AI nie odczytało pliku'
  // Sesja Access wygasła: po zalogowaniu pójdzie, nie ma czego liczyć.
  if (status === 401 || status === 403) return { kind: 'retry' }
  if (status >= 400 && status < 500) return { kind: 'permanent', error }
  // Serwer odpowiedział błędem (nie brak sieci): liczymy próby, żeby plik nie krążył bez końca.
  const next = attempts + 1
  return next >= MAX_ATTEMPTS ? { kind: 'permanent', error } : { kind: 'retry', attempts: next }
}
