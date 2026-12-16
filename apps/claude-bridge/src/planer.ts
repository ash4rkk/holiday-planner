import type { Config } from './config'
import { type BridgeEvent, type BridgeReply, type LocalJob, SECRET_HEADER } from './protocol'

// Rozmowa z planerem po HTTP: pośrednik sam łączy się z serwerem, na komputerze nic nie nasłuchuje.

/** Błąd, którego ponawianie nie naprawi (zły sekret, funkcja wyłączona na serwerze). */
export class FatalError extends Error {}

export class Planer {
  constructor(private readonly config: Config) {}

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      [SECRET_HEADER]: this.config.secret,
      ...(this.config.accessId && {
        'CF-Access-Client-Id': this.config.accessId,
        'CF-Access-Client-Secret': this.config.accessSecret ?? '',
      }),
    }
  }

  private async request(path: string, init: RequestInit & { timeoutMs: number }) {
    const { timeoutMs, signal, ...rest } = init
    const signals = [AbortSignal.timeout(timeoutMs), signal].filter(Boolean) as AbortSignal[]
    const res = await fetch(`${this.config.url}${path}`, {
      ...rest,
      headers: this.headers(),
      redirect: 'manual',
      signal: AbortSignal.any(signals),
    })
    if (res.status === 401) throw new FatalError('planer odrzucił sekret (LOCAL_CLAUDE_SECRET)')
    if (res.status === 404 && path.endsWith('/next'))
      throw new FatalError(
        'lokalny Claude nie jest włączony na serwerze (brak LOCAL_CLAUDE_SECRET)',
      )
    // Access bez ważnego tokenu przekierowuje na logowanie albo odpowiada 403.
    if (res.status === 403 || (res.status >= 300 && res.status < 400))
      throw new FatalError('Cloudflare Access nie wpuścił — sprawdź token serwisowy (CF_ACCESS_*)')
    return res
  }

  /** Następne zadanie albo `null` (serwer trzyma zapytanie ok. 25 s). */
  async next(signal?: AbortSignal): Promise<LocalJob | null> {
    const res = await this.request('/api/ai/local/bridge/next', {
      method: 'GET',
      timeoutMs: 40_000,
      signal,
    })
    if (res.status === 204) return null
    if (!res.ok) throw new Error(`planer: ${res.status}`)
    return (await res.json()) as LocalJob
  }

  /** Zdarzenie zadania; przy narzędziu odpowiedź niesie wynik. */
  async event(jobId: string, event: BridgeEvent): Promise<BridgeReply> {
    const res = await this.request('/api/ai/local/bridge/event', {
      method: 'POST',
      body: JSON.stringify({ jobId, event }),
      // Narzędzie (geokodowanie propozycji, odczyt pliku) potrafi chwilę potrwać.
      timeoutMs: 90_000,
    })
    if (res.status === 410) return { ok: false, aborted: true }
    if (!res.ok) throw new Error(`planer: ${res.status}`)
    return (await res.json()) as BridgeReply
  }

  /** Które z trwających zadań osoba przerwała. */
  async aborted(ids: string[]): Promise<string[]> {
    const res = await this.request('/api/ai/local/bridge/aborted', {
      method: 'POST',
      body: JSON.stringify({ ids }),
      timeoutMs: 10_000,
    })
    if (!res.ok) return []
    return ((await res.json()) as { aborted: string[] }).aborted
  }
}
