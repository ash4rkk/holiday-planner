import { log } from './log'
import { FatalError, type Planer } from './planer'
import type { LocalJob } from './protocol'
import { runJob } from './run-job'

// Pętla pośrednika: dwa „miejsca” pytają planer o zadania (najwyżej 2 zadania naraz), po błędzie
// sieci czekają coraz dłużej (do minuty). Co 3 s pytamy, czy osoba nie przerwała trwających zadań.

export const SLOTS = 2
const ABORT_CHECK_MS = 3_000
const MAX_BACKOFF_MS = 60_000

export function backoff(failures: number): number {
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, failures - 1))
}

/** Wykonanie zadania (w Agent SDK; w testach udawane). */
export type JobRunner = (job: LocalJob, planer: Planer, abort: AbortController) => Promise<void>

export async function runLoop(
  planer: Planer,
  stop: AbortSignal,
  run: JobRunner = runJob,
): Promise<void> {
  const running = new Map<string, AbortController>()
  let online: boolean | undefined
  const setOnline = (value: boolean) => {
    if (online === value) return
    online = value
    if (value) log.info('● połączony z planerem — czekam na zadania')
    else log.warn('brak połączenia z planerem — ponawiam')
  }
  let fatal: FatalError | undefined

  const watcher = setInterval(async () => {
    if (!running.size) return
    const ids = await planer.aborted([...running.keys()]).catch(() => [])
    for (const id of ids) running.get(id)?.abort()
  }, ABORT_CHECK_MS)
  stop.addEventListener('abort', () => {
    for (const controller of running.values()) controller.abort()
  })

  async function slot() {
    let failures = 0
    while (!stop.aborted && !fatal) {
      try {
        const job = await planer.next(stop)
        failures = 0
        setOnline(true)
        if (!job) continue
        const controller = new AbortController()
        running.set(job.id, controller)
        try {
          await run(job, planer, controller)
        } finally {
          running.delete(job.id)
        }
      } catch (error) {
        if (stop.aborted) break
        if (error instanceof FatalError) {
          fatal = error
          break
        }
        failures++
        setOnline(false)
        await new Promise((r) => setTimeout(r, backoff(failures)))
      }
    }
  }

  // Od razu sprawdzamy sekret i Access (długie zapytanie o zadanie wraca dopiero po ok. 25 s).
  try {
    await planer.aborted([])
    setOnline(true)
  } catch (error) {
    if (error instanceof FatalError) throw error
    setOnline(false)
  }
  await Promise.all(Array.from({ length: SLOTS }, slot))
  clearInterval(watcher)
  if (fatal) throw fatal
}
