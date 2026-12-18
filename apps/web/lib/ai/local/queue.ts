import type {
  BridgeErrorKind,
  BridgeEvent,
  BridgeReply,
  BridgeToolResult,
  LocalJob,
  LocalUsage,
} from './protocol'

// Kolejka zadań lokalnego Claude w pamięci procesu web (jedna replika — jak `chat-runs.ts`).
// Pośrednik pyta o zadanie długim zapytaniem (`next`), odsyła zdarzenia (`event`) i dowiaduje się
// o przerwaniu z odpowiedzi na zdarzenie albo z `aborted`. Bez bazy: po restarcie web trwające
// zadania kończą się błędem „rozłączony” po stronie pośrednika (nieznane zadanie = przerwane).

/** Tyle czeka długie zapytanie o zadanie (pod limitem 100 s Cloudflare). */
export const POLL_MS = 25_000
/** Pośrednik jest „połączony”, gdy pytał w tym czasie (albo właśnie czeka na zadanie). */
export const SEEN_MS = 40_000
/** Zadanie, którego nikt nie odebrał w tym czasie, kończy się błędem „rozłączony”. */
export const PICKUP_MS = 30_000
/** Trwające zadanie bez żadnego zdarzenia w tym czasie (pośrednik pinguje co 15 s) = zerwane. */
export const SILENCE_MS = 45_000
/** Najwięcej zadań naraz u pośrednika; kolejne czekają w kolejności przyjścia. */
export const MAX_RUNNING = 2

/** Dlaczego zadanie się nie udało: `unavailable` — brak pośrednika, reszta — w trakcie. */
export type LocalErrorKind = 'unavailable' | 'disconnected' | 'aborted' | BridgeErrorKind

export class LocalError extends Error {
  constructor(
    readonly kind: LocalErrorKind,
    message?: string,
  ) {
    super(message ?? `lokalny Claude: ${kind}`)
    this.name = 'LocalError'
  }
}

export type LocalOutcome = {
  text: string
  output: unknown
  sources: { url: string; title: string }[]
  stop: 'end' | 'refusal' | 'max_tokens'
  model?: string
  usage?: LocalUsage
}

export type JobHooks = {
  onText?: (delta: string) => void
  onStatus?: (text: string) => void
  onTool?: (call: { id: string; name: string; input: unknown }) => Promise<BridgeToolResult>
  signal?: AbortSignal
}

const UNAVAILABLE = new Set<LocalErrorKind>(['unavailable', 'disconnected', 'limit', 'auth'])

/**
 * Lokalnego Claude nie ma albo nie może odpowiedzieć (niepołączony, odpadł, limit subskrypcji,
 * wylogowany) — dla importu „czeka”, dla nazwy miejsca „niepołączony”. Przerwanie, przekroczony
 * czas i inne błędy idą jak przy API.
 */
export const localUnavailable = (error: unknown): error is LocalError =>
  error instanceof LocalError && UNAVAILABLE.has(error.kind)

type Entry = {
  job: LocalJob
  hooks: JobHooks
  resolve: (outcome: LocalOutcome) => void
  reject: (error: LocalError) => void
  timer?: ReturnType<typeof setTimeout>
  /** Trwa obsługa narzędzia na serwerze — cisza od pośrednika jest wtedy w porządku. */
  busy: number
}

type Waiter = (job: LocalJob | null) => void

export class LocalQueue {
  private queued: Entry[] = []
  private running = new Map<string, Entry>()
  private waiters: Waiter[] = []
  private lastSeen = Number.NEGATIVE_INFINITY

  constructor(private readonly now: () => number = Date.now) {}

  /** Czy pośrednik jest teraz połączony. */
  connected(): boolean {
    return this.waiters.length > 0 || this.now() - this.lastSeen < SEEN_MS
  }

  /** Zadanie dla lokalnego Claude; wynik albo `LocalError`. */
  submit(job: Omit<LocalJob, 'id'>, hooks: JobHooks = {}): Promise<LocalOutcome> {
    return new Promise((resolve, reject) => {
      if (hooks.signal?.aborted) return reject(new LocalError('aborted'))
      if (!this.connected()) return reject(new LocalError('unavailable'))
      const entry: Entry = {
        job: { ...job, id: crypto.randomUUID() },
        hooks,
        resolve,
        reject,
        busy: 0,
      }
      hooks.signal?.addEventListener('abort', () => this.finish(entry, new LocalError('aborted')), {
        once: true,
      })
      this.queued.push(entry)
      this.dispatch()
    })
  }

  /** Długie zapytanie pośrednika: następne zadanie albo `null` po `waitMs`. */
  next(waitMs = POLL_MS, signal?: AbortSignal): Promise<LocalJob | null> {
    this.lastSeen = this.now()
    return new Promise((resolve) => {
      let done = false
      const waiter: Waiter = (job) => {
        if (done) return
        done = true
        clearTimeout(timer)
        this.waiters = this.waiters.filter((w) => w !== waiter)
        // Samo wygaśnięcie zapytania nie świadczy, że pośrednik jeszcze jest (mógł zniknąć,
        // a przerwanie nie doszło przez tunel) — „widziany” liczy się od zapytania.
        if (job) this.lastSeen = this.now()
        resolve(job)
      }
      const timer = setTimeout(() => waiter(null), waitMs)
      signal?.addEventListener('abort', () => waiter(null), { once: true })
      this.waiters.push(waiter)
      this.dispatch()
    })
  }

  /** Zdarzenie zadania od pośrednika. Nieznane albo przerwane zadanie → `aborted`. */
  async event(jobId: string, event: BridgeEvent): Promise<BridgeReply> {
    this.lastSeen = this.now()
    const entry = this.running.get(jobId)
    if (!entry) return { ok: false, aborted: true }
    this.arm(entry)
    switch (event.type) {
      case 'text':
        entry.hooks.onText?.(event.delta)
        return { ok: true }
      case 'status':
        entry.hooks.onStatus?.(event.text)
        return { ok: true }
      case 'ping':
        return { ok: true }
      case 'tool': {
        if (!entry.hooks.onTool)
          return { ok: true, result: { content: 'narzędzie niedostępne', isError: true } }
        entry.busy++
        clearTimeout(entry.timer)
        try {
          const result = await entry.hooks.onTool({
            id: event.id,
            name: event.name,
            input: event.input,
          })
          if (!this.running.has(jobId)) return { ok: false, aborted: true }
          return { ok: true, result }
        } catch (error) {
          return { ok: true, result: { content: String(error), isError: true } }
        } finally {
          entry.busy--
          if (this.running.has(jobId)) this.arm(entry)
        }
      }
      case 'done':
        this.finish(entry, {
          text: event.text,
          output: event.output ?? null,
          sources: event.sources ?? [],
          stop: event.stop ?? 'end',
          model: event.model,
          usage: event.usage,
        })
        return { ok: true }
      case 'error':
        this.finish(entry, new LocalError(event.kind, event.message))
        return { ok: true }
    }
  }

  /** Z podanych zadań te, które już nie trwają (przerwane przez osobę albo zakończone). */
  aborted(ids: string[]): string[] {
    this.lastSeen = this.now()
    return ids.filter((id) => !this.running.has(id))
  }

  private dispatch() {
    while (this.queued.length && this.waiters.length && this.running.size < MAX_RUNNING) {
      const entry = this.queued.shift() as Entry
      const waiter = this.waiters[0] as Waiter
      this.running.set(entry.job.id, entry)
      this.arm(entry)
      waiter(entry.job)
    }
    this.armPickup()
  }

  /**
   * Zegar odbioru tylko dla zadań, które mogą już trafić do pośrednika (wolne miejsce z
   * `MAX_RUNNING`). Nieodebrane w czasie = pośrednika nie ma; czekanie na miejsce się nie liczy.
   */
  private armPickup() {
    const free = MAX_RUNNING - this.running.size
    this.queued.slice(0, Math.max(0, free)).forEach((entry) => {
      entry.timer ??= setTimeout(
        () => this.finish(entry, new LocalError('disconnected', 'nikt nie odebrał zadania')),
        PICKUP_MS,
      )
    })
  }

  /** Zegar ciszy trwającego zadania od nowa (wstrzymany, gdy serwer obsługuje narzędzie). */
  private arm(entry: Entry) {
    clearTimeout(entry.timer)
    if (entry.busy > 0) return
    entry.timer = setTimeout(
      () => this.finish(entry, new LocalError('disconnected', 'lokalny Claude ucichł')),
      SILENCE_MS,
    )
  }

  private finish(entry: Entry, result: LocalOutcome | LocalError) {
    const id = entry.job.id
    const wasQueued = this.queued.includes(entry)
    if (!wasQueued && !this.running.has(id)) return
    clearTimeout(entry.timer)
    this.queued = this.queued.filter((e) => e !== entry)
    this.running.delete(id)
    if (result instanceof LocalError) entry.reject(result)
    else entry.resolve(result)
    this.dispatch()
  }
}

const KEY = Symbol.for('planer.localClaudeQueue')

/** Jedna kolejka na proces (trasy Next mogą mieć osobne kopie modułu — stąd `globalThis`). */
export function localQueue(): LocalQueue {
  const g = globalThis as { [KEY]?: LocalQueue }
  g[KEY] ??= new LocalQueue()
  return g[KEY]
}
