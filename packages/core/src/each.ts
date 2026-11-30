// Pętla zadań w tle po wielu elementach (np. wyjazdach): błąd jednego nie zatrzymuje pozostałych.
// Bez tego wyjazd z uszkodzonym dokumentem albo chwilowym błędem trasy blokował „czas wyjść”
// i podsumowania wszystkich wyjazdów po nim — przy każdym kolejnym sprawdzeniu.

export async function eachSafe<T>(
  items: Iterable<T>,
  run: (item: T) => Promise<void>,
  onError: (item: T, error: unknown) => void | Promise<void>,
): Promise<void> {
  for (const item of items) {
    try {
      await run(item)
    } catch (error) {
      await onError(item, error)
    }
  }
}

/**
 * Zadania o tym samym kluczu jedno po drugim (inne klucze równolegle). Bez tego dwa przeliczenia
 * przypomnień jednego wyjazdu szły naraz, a transakcja ze starszego stanu potrafiła zostawić wpisy
 * ze starą godziną.
 */
export function serialByKey() {
  const tails = new Map<string, Promise<unknown>>()
  return <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const prev = tails.get(key) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(job)
    const tail = next.catch(() => {})
    tails.set(key, tail)
    // Ostatnie w kolejce sprząta klucz, żeby mapa nie rosła.
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key)
    })
    return next
  }
}
