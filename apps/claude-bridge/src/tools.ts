import type { SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { BridgeToolResult, LocalTool, PromptBlock } from './protocol'

// Narzędzia planera z zadania (JSON Schema) → narzędzia SDK. Pośrednik nie zna planera: każde
// wywołanie odsyła na serwer i oddaje modelowi jego wynik.

type CallToolResult = Awaited<ReturnType<SdkMcpToolDefinition['handler']>>

/** JSON Schema obiektu → kształt Zod, którego wymaga SDK. */
export function shapeOf(schema: Record<string, unknown>): z.ZodRawShape {
  const parsed = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0])
  return parsed instanceof z.ZodObject ? parsed.shape : {}
}

type McpBlock = CallToolResult['content'][number]

/** Blok z serwera → blok MCP. PDF (odczyt biletu) jako zasób osadzony z treścią w base64. */
function mcpBlock(b: PromptBlock): McpBlock {
  if (b.type === 'text') return { type: 'text', text: b.text }
  if (b.type === 'image')
    return { type: 'image', data: b.source.data, mimeType: b.source.media_type }
  return {
    type: 'resource',
    resource: {
      uri: `planer://plik/${encodeURIComponent(b.title ?? 'plik.pdf')}`,
      mimeType: b.source.media_type,
      blob: b.source.data,
    },
  }
}

/** Wynik narzędzia z serwera → wynik MCP (tekst, zdjęcie, PDF). */
export function toMcpResult(result: BridgeToolResult): CallToolResult {
  const blocks =
    typeof result.content === 'string'
      ? [{ type: 'text' as const, text: result.content }]
      : result.content.map(mcpBlock)
  return { content: blocks, ...(result.isError && { isError: true }) }
}

export function planerTools(
  tools: LocalTool[],
  call: (name: string, input: unknown) => Promise<BridgeToolResult>,
): SdkMcpToolDefinition[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: shapeOf(t.input_schema),
    handler: async (args: unknown) => toMcpResult(await call(t.name, args)),
  }))
}
