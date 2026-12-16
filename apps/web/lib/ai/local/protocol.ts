// Protokół między planerem a lokalnym Claude (`apps/claude-bridge`). Pośrednik ma kopię tych typów
// w `apps/claude-bridge/src/protocol.ts` — przy zmianie popraw obie (pośrednik nie importuje webu).

/** Nagłówek z sekretem `LOCAL_CLAUDE_SECRET` w każdym zapytaniu pośrednika. */
export const SECRET_HEADER = 'x-local-claude-secret'

export type PromptBlock =
  | { type: 'text'; text: string }
  | {
      type: 'image'
      source: { type: 'base64'; media_type: string; data: string }
    }
  | {
      type: 'document'
      source: { type: 'base64'; media_type: 'application/pdf'; data: string }
      title?: string | null
    }

/** Narzędzie planera: nazwa, opis i JSON Schema wejścia (jak w Messages API). */
export type LocalTool = { name: string; description: string; input_schema: Record<string, unknown> }

/** Zadanie dla lokalnego Claude: wszystko, czego potrzebuje jedna tura. */
export type LocalJob = {
  id: string
  kind: 'chat' | 'import' | 'place'
  model: string
  effort: 'low' | 'medium'
  /** Prompt systemowy planera (połączone części). */
  system: string
  /** Narzędzia planera; wykonuje je serwer (zdarzenie `tool`). */
  tools: LocalTool[]
  /** Jedna wiadomość użytkownika: zapis rozmowy, pliki, bieżące pytanie. */
  prompt: PromptBlock[]
  /** Schemat ustrukturyzowanego wyniku (`outputFormat: json_schema`). */
  outputSchema?: Record<string, unknown>
  /** Najwięcej rund agenta (narzędzia i wyszukiwanie liczą się jak rundy). */
  maxTurns: number
}

export type LocalUsage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

/** Rodzaj błędu zgłaszanego przez pośrednika: limit subskrypcji, logowanie, inny. */
export type BridgeErrorKind = 'limit' | 'auth' | 'other'

/** Zdarzenie zadania od pośrednika (`POST /api/ai/local/bridge/event`). */
export type BridgeEvent =
  | { type: 'text'; delta: string }
  | { type: 'status'; text: string }
  /** „Żyję” w czasie ciszy (rozumowanie, wyszukiwanie) — inaczej serwer uzna zadanie za zerwane. */
  | { type: 'ping' }
  | { type: 'tool'; id: string; name: string; input: unknown }
  | {
      type: 'done'
      text: string
      output?: unknown
      sources?: { url: string; title: string }[]
      stop?: 'end' | 'refusal' | 'max_tokens'
      model?: string
      usage?: LocalUsage
    }
  | { type: 'error'; kind: BridgeErrorKind; message?: string }

/** Wynik narzędzia dla pośrednika: tekst albo bloki (tekst, zdjęcie), ewentualnie błąd. */
export type BridgeToolResult = {
  content: string | ({ type: 'text'; text: string } | Extract<PromptBlock, { type: 'image' }>)[]
  isError?: boolean
}

/** Odpowiedź na zdarzenie: `aborted` — zadanie przerwane albo nieznane, pośrednik przerywa SDK. */
export type BridgeReply = { ok: true; result?: BridgeToolResult } | { ok: false; aborted: true }
