import type { McpSdkServerConfigWithInstance, Options } from '@anthropic-ai/claude-agent-sdk'
import type { LocalJob } from './protocol'

// Zadanie planera → opcje Agent SDK. Tu jest cała klatka lokalnego Claude: prompt planera zamiast
// presetu Claude Code, żadnych ustawień, CLAUDE.md ani hooków z komputera, z wbudowanych narzędzi
// tylko wyszukiwanie i pobieranie stron, a narzędzia planera wykonuje serwer.

/** Nazwa serwera MCP z narzędziami planera (w SDK narzędzia nazywają się `mcp__planer__…`). */
export const SERVER = 'planer'
/** Jedyne wbudowane narzędzia Claude Code, które lokalny Claude dostaje. */
export const BUILTIN_TOOLS = ['WebSearch', 'WebFetch'] as const

export const mcpName = (tool: string) => `mcp__${SERVER}__${tool}`

export function jobOptions(
  job: LocalJob,
  ctx: { cwd: string; abortController: AbortController; server: McpSdkServerConfigWithInstance },
): Options {
  return {
    systemPrompt: job.system,
    // Bez ustawień użytkownika, projektu i lokalnych: żadnego CLAUDE.md, hooków ani uprawnień.
    settingSources: [],
    tools: [...BUILTIN_TOOLS],
    mcpServers: { [SERVER]: ctx.server },
    strictMcpConfig: true,
    skills: [],
    // Dozwolone narzędzia przechodzą same, reszta jest odrzucana bez pytania w terminalu.
    allowedTools: [...BUILTIN_TOOLS, ...job.tools.map((t) => mcpName(t.name))],
    permissionMode: 'dontAsk',
    model: job.model,
    effort: job.effort,
    maxTurns: job.maxTurns,
    ...(job.outputSchema && {
      outputFormat: { type: 'json_schema' as const, schema: job.outputSchema },
    }),
    includePartialMessages: true,
    // Pusty katalog tymczasowy i bez zapisu sesji na dysku.
    cwd: ctx.cwd,
    persistSession: false,
    abortController: ctx.abortController,
  }
}
