import type { SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { BridgeToolResult, LocalTool } from './protocol'

// Narzędzia planera z zadania (JSON Schema) → narzędzia SDK. Pośrednik nie zna planera: każde
// wywołanie odsyła na serwer i oddaje modelowi jego wynik.

type CallToolResult = Awaited<ReturnType<SdkMcpToolDefinition['handler']>>

/** JSON Schema obiektu → kształt Zod, którego wymaga SDK. */
export function shapeOf(schema: Record<string, unknown>): z.ZodRawShape {
  const parsed = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0])
  return parsed instanceof z.ZodObject ? parsed.shape : {}
}

/** Wynik narzędzia z serwera → wynik MCP (tekst, zdjęcie). */
export function toMcpResult(result: BridgeToolResult): CallToolResult {
  const blocks =
    typeof result.content === 'string'
      ? [{ type: 'text' as const, text: result.content }]
      : result.content.map((b) =>
          b.type === 'text'
            ? { type: 'text' as const, text: b.text }
            : { type: 'image' as const, data: b.source.data, mimeType: b.source.media_type },
        )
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
