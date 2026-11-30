import type Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { CHAT_TOOLS, PROPOSE_CARDS, PROPOSE_CHANGES, PROPOSE_PLACE_CHECK } from './tools'

// Tryb strict psuje się cicho: jedno pole poza `required` albo o kilka pól z unią typów za dużo
// i każde pytanie do czatu kończy się 400. Te testy pilnują zasad, których nie widać w typach.

type Schema = {
  type?: unknown
  properties?: Record<string, Schema>
  items?: Schema
  required?: string[]
  additionalProperties?: boolean
  anyOf?: Schema[]
}

const schemaOf = (tool: Anthropic.Beta.BetaTool) => tool.input_schema as Schema

/** Pola z unią typów (`['string','null']`, `anyOf`) — tryb strict przyjmuje ich najwyżej 16. */
const UNION_LIMIT = 16

function countUnions(schema: Schema): number {
  let n = 0
  if (Array.isArray(schema.type) || schema.anyOf) n += 1
  for (const child of Object.values(schema.properties ?? {})) n += countUnions(child)
  if (schema.items) n += countUnions(schema.items)
  return n
}

/** Każdy obiekt w schemacie: wszystkie pola w `required` i zamknięty na nieznane. */
function checkObjects(schema: Schema, path: string, problems: string[]) {
  if (schema.properties) {
    const keys = Object.keys(schema.properties)
    const required = schema.required ?? []
    for (const key of keys)
      if (!required.includes(key)) problems.push(`${path}.${key} nie jest w required`)
    for (const key of required)
      if (!keys.includes(key)) problems.push(`${path}: required ma nieistniejące ${key}`)
    if (schema.additionalProperties !== false)
      problems.push(`${path} bez additionalProperties: false`)
  }
  for (const [key, child] of Object.entries(schema.properties ?? {}))
    checkObjects(child, `${path}.${key}`, problems)
  if (schema.items) checkObjects(schema.items, `${path}[]`, problems)
}

const strictTools = CHAT_TOOLS.filter(
  (t): t is Anthropic.Beta.BetaTool => 'strict' in t && t.strict === true,
)

describe('narzędzia czatu', () => {
  it('w trybie strict mieszczą się w limicie pól z unią typów', () => {
    const unions = strictTools.reduce((sum, t) => sum + countUnions(schemaOf(t)), 0)
    expect(unions).toBeLessThanOrEqual(UNION_LIMIT)
  })

  it.each(strictTools.map((t) => [t.name, t] as const))(
    '%s: wszystkie pola w required, bez dodatkowych',
    (_name, tool) => {
      const problems: string[] = []
      checkObjects(schemaOf(tool), tool.name, problems)
      expect(problems).toEqual([])
    },
  )

  it('propose_changes nie jest strict (ma za dużo pól z unią typów)', () => {
    // Celowo: `nullable` w nim przekroczyłoby wspólny limit. Normalizacja w core sprawdza pola.
    expect('strict' in PROPOSE_CHANGES && PROPOSE_CHANGES.strict).not.toBe(true)
  })

  it('propose_cards i propose_changes mają kwotę z widełkami', () => {
    for (const tool of [PROPOSE_CARDS, PROPOSE_CHANGES]) {
      const props =
        schemaOf(tool).properties?.[tool === PROPOSE_CARDS ? 'cards' : 'changes']?.items?.properties
      expect(Object.keys(props ?? {})).toContain('amount')
      expect(Object.keys(props ?? {})).toContain('amount_max')
    }
  })

  it('propose_changes umie odchudzić dzień', () => {
    const props = schemaOf(PROPOSE_CHANGES).properties?.changes?.items?.properties
    expect(Object.keys(props ?? {})).toContain('to_ideas')
    expect(Object.keys(props ?? {})).toContain('skip')
  })

  it('propose_place_check pyta o godziny i o bilety jednym razem', () => {
    const props = schemaOf(PROPOSE_PLACE_CHECK).properties?.cards?.items?.properties
    expect(Object.keys(props ?? {})).toEqual([
      'card_id',
      'week',
      'exceptions',
      'note',
      'source',
      'needs_booking',
      'tickets_url',
      'booking_by',
      'booking_note',
    ])
  })

  it('nazwy narzędzi są unikalne', () => {
    const names = CHAT_TOOLS.map((t) => t.name)
    expect(new Set(names).size).toBe(names.length)
  })
})
