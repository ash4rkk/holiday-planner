import Anthropic from '@anthropic-ai/sdk'
import { CHAT_INSTRUCTIONS } from '../lib/ai/prompts'
import { CHAT_TOOLS } from '../lib/ai/tools'

// Model z env wprost: `lib/ai/client.ts` jest `server-only` i poza Nextem rzuca wyjątkiem.
const AI_MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5'

// Czy API przyjmuje schematy narzędzi czatu. Liczenie tokenów nic nie kosztuje i nie zużywa limitu,
// a odrzuca dokładnie to, co w trybie strict psuje się cicho: pole poza `required`, za dużo pól
// z unią typów, zły schemat. Uruchom przed wdrożeniem zmian w narzędziach:
//   pnpm --filter @planer/web check:ai     (wymaga ANTHROPIC_API_KEY w apps/web/.env.local)

async function main() {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error('● brak ANTHROPIC_API_KEY — nie ma czym zapytać API')
    process.exit(2)
  }
  const client = new Anthropic({ maxRetries: 0, timeout: 30_000 })
  try {
    const count = await client.beta.messages.countTokens({
      model: AI_MODEL,
      system: [{ type: 'text', text: CHAT_INSTRUCTIONS }],
      tools: [...CHAT_TOOLS],
      messages: [{ role: 'user', content: 'co mamy dziś?' }],
    })
    console.log(`✓ API przyjęło ${CHAT_TOOLS.length} narzędzi (model ${AI_MODEL})`)
    console.log(`  prompt systemowy z narzędziami: ${count.input_tokens} tokenów`)
  } catch (error) {
    console.error('● API odrzuciło narzędzia:')
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}

void main()
