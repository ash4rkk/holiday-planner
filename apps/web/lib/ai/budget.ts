import 'server-only'
import {
  type AiKind,
  type AiSource,
  costUsd,
  parseBudgetPln,
  sourceCostUsd,
  type UsageLike,
} from '@planer/core'
import { aiUsage, and, eq, getDb, gte, sql } from '@planer/core/db'
import { getRates } from '@planer/core/fx'
import { AI_MODEL } from '@/lib/ai/client'

// Koszt wywołań AI w złotych i limit miesięczny (domyślnie ok. 20 zł). Cennik w @planer/core
// (ai-cost.ts).

const USD_PLN_FALLBACK = 4.2
const DEFAULT_BUDGET_PLN = 20

// Zła wartość w env (np. „20zł”) daje domyślny limit — wcześniej NaN wyłączał limit całkiem.
const rawBudget = process.env.AI_MONTHLY_BUDGET_PLN
export const MONTHLY_BUDGET_PLN = parseBudgetPln(rawBudget, DEFAULT_BUDGET_PLN)
if (rawBudget?.trim() && parseBudgetPln(rawBudget, -1) < 0)
  console.warn(
    `[ai] AI_MONTHLY_BUDGET_PLN="${rawBudget}" to nie kwota — limit ${DEFAULT_BUDGET_PLN} zł`,
  )

/**
 * Najgorszy koszt jednego wywołania (pełne max_tokens) — wywołanie startuje tylko, gdy tyle
 * jeszcze zostało, więc limit nie przekracza się o całe wywołanie.
 */
export const WORST_CASE = {
  /** Jedna runda czatu: historia z kartami, max_tokens 16000, 8 wyszukiwań (godziny otwarcia). */
  chatRound: {
    input_tokens: 30_000,
    output_tokens: 16_000,
    server_tool_use: { web_search_requests: 8 },
  },
  /** Import pliku: zdjęcie albo PDF kilku stron, max_tokens 16000. */
  import: { input_tokens: 30_000, output_tokens: 16_000 },
  /** Nazwa miejsca: krótkie pytanie, max_tokens 1000. */
  place: { input_tokens: 1_000, output_tokens: 1_000 },
} satisfies Record<string, UsageLike>

async function usdPln(): Promise<number> {
  const today = Temporal.Now.plainDateISO('Europe/Warsaw').toString()
  const rates = await getRates([{ currency: 'USD', date: today }], today).catch(() => ({}))
  return (rates as Record<string, number>)[`USD|${today}`] ?? USD_PLN_FALLBACK
}

// Początek miesiąca w Warszawie; przesunięcie strefy zależy od pory roku (zimą +1, latem +2).
const monthStart = () =>
  new Date(
    Temporal.Now.zonedDateTimeISO('Europe/Warsaw').with({ day: 1 }).startOfDay().epochMilliseconds,
  )

// Limit i koszty liczą tylko płatne API; lokalny Claude ma osobny licznik.
const thisMonthApi = () => and(gte(aiUsage.createdAt, monthStart()), eq(aiUsage.source, 'api'))

/** Wydatki AI w bieżącym miesiącu (zł). */
export async function spentThisMonthPln(): Promise<number> {
  const [row] = await getDb()
    .select({ total: sql<number>`coalesce(sum(${aiUsage.costPln}), 0)` })
    .from(aiUsage)
    .where(thisMonthApi())
  return Number(row?.total ?? 0)
}

/**
 * Ile odpowiedzi czatu dał lokalny Claude w tym miesiącu — poza limitem. Droga `local` zapisuje
 * jeden wiersz na turę, więc wiersz czatu = odpowiedź; importy i nazwy miejsc się nie liczą.
 */
export async function localAnswersThisMonth(): Promise<number> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(
      and(
        gte(aiUsage.createdAt, monthStart()),
        eq(aiUsage.source, 'local'),
        eq(aiUsage.kind, 'chat'),
      ),
    )
  return Number(row?.n ?? 0)
}

/** Wydatki miesiąca po rodzaju wywołania — bez tego nie wiadomo, co zjada limit. */
export async function spentByKindThisMonth(): Promise<
  { kind: string; pln: number; calls: number; cacheRead: number }[]
> {
  const rows = await getDb()
    .select({
      kind: aiUsage.kind,
      pln: sql<number>`coalesce(sum(${aiUsage.costPln}), 0)`,
      calls: sql<number>`count(*)::int`,
      cacheRead: sql<number>`coalesce(sum(${aiUsage.cacheReadTokens}), 0)::bigint`,
    })
    .from(aiUsage)
    .where(thisMonthApi())
    .groupBy(aiUsage.kind)
  return rows
    .map((r) => ({
      kind: r.kind,
      pln: Number(r.pln),
      calls: Number(r.calls),
      cacheRead: Number(r.cacheRead),
    }))
    .sort((a, b) => b.pln - a.pln)
}

export async function budgetLeftPln(): Promise<number> {
  return MONTHLY_BUDGET_PLN - (await spentThisMonthPln())
}

/** Czy w limicie zmieści się wywołanie o takim najgorszym koszcie. */
export async function budgetAllows(worst: UsageLike, model = AI_MODEL): Promise<boolean> {
  const [left, rate] = await Promise.all([budgetLeftPln(), usdPln()])
  return left > 0 && left >= costUsd(model, worst) * rate
}

export type UsageEntry = {
  /** Brak = wywołanie bez osoby (np. rozwijanie linku w tle). */
  userId: string | null
  kind: AiKind
  model: string
  usage: UsageLike
  /** Bez — API. Lokalny Claude zapisuje się z kosztem 0. */
  source?: AiSource
}

export async function recordUsage(entry: UsageEntry) {
  const source = entry.source ?? 'api'
  const usd = sourceCostUsd(source, entry.model, entry.usage)
  const pln = usd === 0 ? 0 : usd * (await usdPln())
  await getDb()
    .insert(aiUsage)
    .values({
      userId: entry.userId,
      kind: entry.kind,
      model: entry.model,
      inputTokens: entry.usage.input_tokens,
      outputTokens: entry.usage.output_tokens,
      cacheReadTokens: entry.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: entry.usage.cache_creation_input_tokens ?? 0,
      webSearches: entry.usage.server_tool_use?.web_search_requests ?? 0,
      costPln: pln,
      source,
    })
  return pln
}
