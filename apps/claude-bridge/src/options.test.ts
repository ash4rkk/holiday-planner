import { createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
// Tylko w teście: prawdziwe schematy narzędzi czatu (sam pośrednik nie importuje webu).
import { CHAT_TOOLS } from '../../web/lib/ai/tools'
import { backoff } from './loop'
import { BUILTIN_TOOLS, jobOptions, mcpName } from './options'
import type { LocalJob } from './protocol'
import { errorKind, searchSources } from './run-job'
import { planerTools, shapeOf, toMcpResult } from './tools'

// Zasady lokalnego Claude: tylko to, co daje planer — bez ustawień i plików komputera.

const proposeSchema = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          date: { type: ['string', 'null'] },
          type: { type: 'string', enum: ['sight', 'food'] },
        },
        required: ['title', 'date', 'type'],
        additionalProperties: false,
      },
    },
  },
  required: ['cards'],
  additionalProperties: false,
}

const job: LocalJob = {
  id: '00000000-0000-4000-8000-000000000000',
  kind: 'chat',
  model: 'claude-opus-5-5',
  effort: 'medium',
  system: 'Jesteś asystentem w prywatnym planerze wakacji.',
  tools: [{ name: 'propose_cards', description: 'Proponuje karty', input_schema: proposeSchema }],
  prompt: [{ type: 'text', text: 'ułóż dzień' }],
  maxTurns: 12,
}

const ctx = () => ({
  cwd: '/tmp/planer-claude-test',
  abortController: new AbortController(),
  server: createSdkMcpServer({ name: 'planer', tools: [] }),
})

describe('opcje Agent SDK z zadania', () => {
  const options = jobOptions(job, ctx())

  it('prompt planera jako własny prompt, nie preset Claude Code', () => {
    expect(options.systemPrompt).toBe(job.system)
  })

  it('bez ustawień, CLAUDE.md i hooków z komputera', () => {
    expect(options.settingSources).toEqual([])
    expect(options.strictMcpConfig).toBe(true)
    expect(options.persistSession).toBe(false)
    expect(options.skills).toEqual([])
  })

  it('z wbudowanych narzędzi tylko WebSearch i WebFetch', () => {
    expect(options.tools).toEqual(['WebSearch', 'WebFetch'])
    expect(BUILTIN_TOOLS).toEqual(['WebSearch', 'WebFetch'])
  })

  it('narzędzia planera z zadania jako serwer MCP, zatwierdzane bez pytania', () => {
    expect(Object.keys(options.mcpServers ?? {})).toEqual(['planer'])
    expect(options.allowedTools).toEqual(['WebSearch', 'WebFetch', 'mcp__planer__propose_cards'])
    expect(mcpName('read_attachment')).toBe('mcp__planer__read_attachment')
    // Reszta odrzucona bez pytania w terminalu (nie „bypass”).
    expect(options.permissionMode).toBe('dontAsk')
    expect(options.allowDangerouslySkipPermissions).toBeUndefined()
  })

  it('model, poziom rozumowania, rundy i przyrosty tekstu z zadania; pusty katalog roboczy', () => {
    expect(options.model).toBe('claude-opus-5-5')
    expect(options.effort).toBe('medium')
    expect(options.maxTurns).toBe(12)
    expect(options.includePartialMessages).toBe(true)
    expect(options.cwd).toBe('/tmp/planer-claude-test')
    expect(options.outputFormat).toBeUndefined()
  })

  it('schemat wyniku jako outputFormat json_schema', () => {
    const schema = { type: 'object', properties: { query: { type: ['string', 'null'] } } }
    expect(jobOptions({ ...job, outputSchema: schema }, ctx()).outputFormat).toEqual({
      type: 'json_schema',
      schema,
    })
  })
})

describe('narzędzia planera', () => {
  it('JSON Schema z zadania → kształt Zod, który wraca do tego samego schematu', () => {
    const shape = shapeOf(proposeSchema)
    expect(Object.keys(shape)).toEqual(['cards'])
    const back = z.toJSONSchema(z.object(shape)) as unknown as { properties: { cards: unknown } }
    expect(back.properties.cards).toEqual(proposeSchema.properties.cards)
  })

  it('wywołanie odsyła nazwę i wejście, a wynik serwera wraca jako wynik MCP', async () => {
    const calls: unknown[] = []
    const [tool] = planerTools(job.tools, async (name, input) => {
      calls.push({ name, input })
      return { content: 'Pokazano propozycji: 1.' }
    })
    const result = await tool?.handler({ cards: [] }, {})
    expect(calls).toEqual([{ name: 'propose_cards', input: { cards: [] } }])
    expect(result).toEqual({ content: [{ type: 'text', text: 'Pokazano propozycji: 1.' }] })
  })

  it('zdjęcie, PDF i błąd z serwera', () => {
    expect(
      toMcpResult({
        content: [
          { type: 'text', text: 'strona 1' },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAA' } },
        ],
      }),
    ).toEqual({
      content: [
        { type: 'text', text: 'strona 1' },
        { type: 'image', data: 'AAA', mimeType: 'image/jpeg' },
      ],
    })
    expect(
      toMcpResult({
        content: [
          {
            type: 'document',
            source: { type: 'base64', media_type: 'application/pdf', data: 'JVBE' },
            title: 'bilet.pdf',
          },
        ],
      }),
    ).toEqual({
      content: [
        {
          type: 'resource',
          resource: { uri: 'planer://plik/bilet.pdf', mimeType: 'application/pdf', blob: 'JVBE' },
        },
      ],
    })
    expect(toMcpResult({ content: 'nie ma pliku', isError: true })).toEqual({
      content: [{ type: 'text', text: 'nie ma pliku' }],
      isError: true,
    })
  })
})

describe('narzędzia czatu planera w SDK', () => {
  const tools = CHAT_TOOLS.filter((t) => 'input_schema' in t) as {
    name: string
    input_schema: Record<string, unknown>
  }[]

  it('każde narzędzie planera ma w SDK te same pola co w schemacie', () => {
    expect(tools.map((t) => t.name)).toEqual([
      'read_attachment',
      'propose_cards',
      'propose_changes',
      'propose_place_check',
    ])
    for (const tool of tools) {
      const back = z.toJSONSchema(z.object(shapeOf(tool.input_schema)), {
        target: 'draft-7',
      }) as { properties: unknown }
      expect(back.properties, tool.name).toEqual(tool.input_schema.properties)
    }
  })

  it('zadanie z narzędziami planera: każde dozwolone bez pytania', () => {
    const options = jobOptions(
      {
        ...job,
        tools: tools.map((t) => ({ name: t.name, description: '', input_schema: t.input_schema })),
      },
      ctx(),
    )
    expect(options.allowedTools).toEqual([
      'WebSearch',
      'WebFetch',
      'mcp__planer__read_attachment',
      'mcp__planer__propose_cards',
      'mcp__planer__propose_changes',
      'mcp__planer__propose_place_check',
    ])
  })
})

describe('pośrednik', () => {
  it('błędy SDK z rodzajem: limit subskrypcji, logowanie, reszta', () => {
    expect(errorKind('rate_limit')).toBe('limit')
    expect(errorKind('authentication_failed')).toBe('auth')
    expect(errorKind('overloaded')).toBe('other')
    expect(errorKind(undefined)).toBe('other')
  })

  it('źródła z wyniku WebSearch', () => {
    expect(
      searchSources({
        query: 'godziny',
        results: [
          'komentarz',
          { tool_use_id: 'x', content: [{ title: 'Muzeum', url: 'https://mnm.hu' }] },
        ],
      }),
    ).toEqual([{ url: 'https://mnm.hu', title: 'Muzeum' }])
    expect(searchSources(null)).toEqual([])
  })

  it('ponowne łączenie z narastającą przerwą, najwyżej minuta', () => {
    expect([1, 2, 3, 4].map(backoff)).toEqual([1000, 2000, 4000, 8000])
    expect(backoff(20)).toBe(60_000)
  })
})
