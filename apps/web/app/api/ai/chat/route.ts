import Anthropic from '@anthropic-ai/sdk'
import {
  type CardChange,
  type CardLocation,
  type CardProposal,
  decisionsNote,
  normalizeChanges,
  normalizePlaceChecks,
  normalizeProposals,
  PROPOSAL_DECISIONS,
  proposalsSummary,
  readCards,
} from '@planer/core'
import { aiConversations, aiMessages, and, asc, desc, eq, getDb, sql, users } from '@planer/core/db'
import { sendPush } from '@planer/core/push'
import { getAiPushEnabled } from '@planer/core/settings'
import { z } from 'zod'
import {
  budgetAllows,
  MONTHLY_BUDGET_PLN,
  recordUsage,
  spentThisMonthPln,
  WORST_CASE,
} from '@/lib/ai/budget'
import { activeRun, endRun, startRun } from '@/lib/ai/chat-runs'
import { AI_MODEL, aiConfigured, anthropic, fallback } from '@/lib/ai/client'
import { conversationTitle } from '@/lib/ai/conversation-title'
import { dayFacts } from '@/lib/ai/day-facts'
import { attachmentBlock } from '@/lib/ai/files'
import { isPlanningQuestion } from '@/lib/ai/planning'
import { CHAT_INSTRUCTIONS } from '@/lib/ai/prompts'
import { CHAT_TOOLS } from '@/lib/ai/tools'
import { attachmentInDoc, loadTripDoc, nowInTrip, tripContextFor } from '@/lib/ai/trip-data'
import { getCurrentUser } from '@/lib/auth/user'
import { geocode, resolvePlace } from '@/lib/maps-resolve'
import { getTrip } from '@/lib/trips'

type Param = Anthropic.Beta.BetaMessageParam
const MAX_ROUNDS = 6
// Zapas na wynik narzędzia w następnej rundzie (PDF biletu to ok. 1500 tokenów na stronę).
const TOOL_RESULT_TOKENS = 20_000
// Do modelu idzie najwyżej 2 × tyle ostatnich wiadomości — dłuższa rozmowa drożałaby z każdym
// pytaniem. Tniemy skokami o ten krok, nie o jedną wiadomość: początek historii jest wtedy ten sam
// przez 10 kolejnych pytań i cache promptu ją czyta, zamiast zapisywać od nowa.
const HISTORY_STEP = 20
// Cisza w strumieniu (wyszukiwanie, rozumowanie): Cloudflare zrywa połączenie po 100 s bez danych.
const PING_MS = 15_000
const CUT_NOTE = '\n\n_(odpowiedź urwana — zapytaj o dalszy ciąg)_'

const body = z.object({
  tripId: z.string(),
  message: z.string().trim().min(1).max(4000),
  // Brak = nowa rozmowa (tworzy się przy pierwszym pytaniu, pustych rozmów nie ma).
  conversationId: z.string().uuid().nullish(),
})

/** Rozmowa wyjazdu po id; nie z tego wyjazdu albo usunięta → `undefined`. */
async function conversationOf(tripId: string, id: string | null | undefined) {
  if (!id || !z.string().uuid().safeParse(id).success) return undefined
  const [row] = await getDb()
    .select({ id: aiConversations.id })
    .from(aiConversations)
    .where(and(eq(aiConversations.id, id), eq(aiConversations.tripId, tripId)))
  return row?.id
}

/** Ostatnio używana rozmowa wyjazdu — na nią otwiera się czat. */
async function latestConversation(tripId: string) {
  const [row] = await getDb()
    .select({ id: aiConversations.id })
    .from(aiConversations)
    .where(eq(aiConversations.tripId, tripId))
    .orderBy(desc(aiConversations.updatedAt))
    .limit(1)
  return row?.id
}

const touch = (id: string) =>
  getDb().update(aiConversations).set({ updatedAt: new Date() }).where(eq(aiConversations.id, id))

/**
 * Miejsce z propozycji AI: najpierw adres (dokładniejszy), potem nazwa z miastem. Do karty trafia
 * nazwa, adres i współrzędne — jak przy miejscu udostępnionym z Map Google.
 */
async function locate(place?: string, address?: string): Promise<CardLocation | undefined> {
  const name = place ?? address
  if (!name) return undefined
  const at =
    (address ? await geocode(address).catch(() => undefined) : undefined) ??
    (place ? await resolvePlace({ text: place }).catch(() => null) : null)
  return {
    name,
    ...(address && { address }),
    ...(at?.lat !== undefined && at.lng !== undefined && { lat: at.lat, lng: at.lng }),
  }
}

// Ta sama chwila zapisu: pytanie przed odpowiedzią (rola „user” > „assistant” alfabetycznie).
const chronological = [asc(aiMessages.createdAt), desc(aiMessages.role)] as const

/**
 * Wiadomości jednej rozmowy (`conversation`: id albo `new`; bez — ostatnio używana) i czy ktoś
 * właśnie czeka na odpowiedź w wyjeździe.
 */
export async function GET(request: Request) {
  await getCurrentUser()
  const params = new URL(request.url).searchParams
  const tripId = params.get('tripId') ?? ''
  if (!(await getTrip(tripId)))
    return Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })
  const asked = params.get('conversation')
  const conversationId =
    asked === 'new'
      ? undefined
      : ((await conversationOf(tripId, asked)) ?? (await latestConversation(tripId)))
  const rows = conversationId
    ? await getDb()
        .select({
          id: aiMessages.id,
          role: aiMessages.role,
          text: aiMessages.text,
          sources: aiMessages.sources,
          proposals: aiMessages.proposals,
          changes: aiMessages.changes,
          decisions: aiMessages.decisions,
          createdAt: aiMessages.createdAt,
          author: users.name,
        })
        .from(aiMessages)
        .leftJoin(users, eq(users.id, aiMessages.userId))
        .where(eq(aiMessages.conversationId, conversationId))
        .orderBy(...chronological)
    : []
  const run = activeRun(tripId)
  return Response.json({
    conversationId: conversationId ?? null,
    messages: rows,
    configured: aiConfigured(),
    budget: { spent: await spentThisMonthPln(), limit: MONTHLY_BUDGET_PLN },
    pending: run
      ? { author: run.userName, startedAt: run.startedAt, conversationId: run.conversationId }
      : null,
  })
}

const decision = z.object({
  tripId: z.string(),
  messageId: z.string().uuid(),
  key: z.string().regex(/^[pc]\d{1,2}$/),
  value: z.enum(PROPOSAL_DECISIONS as [string, ...string[]]).nullable(),
})

/** Decyzja przy propozycji („do pomysłów”, „zastosuj”, „pomiń”…) albo jej cofnięcie (`null`). */
export async function PATCH(request: Request) {
  await getCurrentUser()
  const parsed = decision.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'zła decyzja' }, { status: 400 })
  const { tripId, messageId, key, value } = parsed.data
  const where = and(eq(aiMessages.id, messageId), eq(aiMessages.tripId, tripId))
  await getDb()
    .update(aiMessages)
    .set({
      decisions:
        value === null
          ? sql`${aiMessages.decisions} - ${key}`
          : sql`${aiMessages.decisions} || jsonb_build_object(${key}::text, ${value}::text)`,
    })
    .where(where)
  return Response.json({ ok: true })
}

/** Komunikat dla osoby zamiast surowego błędu API. */
function errorMessage(error: unknown, stopped: boolean): string {
  if (stopped) return 'przerwano'
  if (error instanceof Anthropic.RateLimitError)
    return 'AI ma teraz za dużo pytań — spróbuj za chwilę'
  if (error instanceof Anthropic.APIConnectionError)
    return 'brak połączenia z AI — spróbuj ponownie'
  if (error instanceof Anthropic.APIError && (error.status === 529 || (error.status ?? 0) >= 500))
    return 'AI jest przeciążone — spróbuj za chwilę'
  return 'AI nie odpowiedziało — spróbuj ponownie'
}

/**
 * Pytanie do czatu → odpowiedź strumieniem SSE (event: text | status | proposal | changes | done |
 * error). Pytanie zapisuje się od razu (widzi je druga osoba), odpowiedź po zakończeniu. Odpowiedź
 * nie zależy od połączenia: zamknięcie czatu jej nie przerywa, tylko „stop” (`/api/ai/chat/stop`).
 * Historia wraca do modelu bez bloków rozumowania (sam tekst + opis propozycji), więc opis wyjazdu
 * w prompcie systemowym może się zmieniać między pytaniami bez unieważniania niczego (tylko cache).
 */
export async function POST(request: Request) {
  const user = await getCurrentUser()
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'puste pytanie' }, { status: 400 })
  const { tripId, message } = parsed.data
  let conversationId = await conversationOf(tripId, parsed.data.conversationId)
  const trip = await getTrip(tripId)
  if (!trip) return Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })
  // Szukanie w całej treści, nie tylko na początku: „możesz mi ułożyć…” też jest planowaniem.
  const planning = isPlanningQuestion(message)
  if (!aiConfigured())
    return Response.json({ error: 'AI nie jest skonfigurowane na serwerze' }, { status: 503 })
  if (!(await budgetAllows(WORST_CASE.chatRound))) {
    return Response.json(
      { error: `limit AI na ten miesiąc (${MONTHLY_BUDGET_PLN} zł) wyczerpany` },
      { status: 402 },
    )
  }
  // Jedna odpowiedź naraz: inaczej dwa pytania widziałyby historię bez siebie nawzajem.
  const busy = activeRun(tripId)
  if (busy)
    return Response.json(
      { error: `${busy.userName} właśnie pyta — poczekaj na odpowiedź` },
      { status: 409 },
    )
  // Rejestracja od razu po sprawdzeniu, bez `await` pomiędzy: inaczej dwa szybkie pytania
  // przeszłyby oba (zapis nowej rozmowy do bazy dawał okno między sprawdzeniem a rejestracją).
  const run = startRun(tripId, user.name, conversationId ?? '')
  const db = getDb()

  let doc: Awaited<ReturnType<typeof loadTripDoc>>
  let context: string
  let history: { role: 'user' | 'assistant'; content: unknown[] }[]
  let questionId: string | undefined
  const prompt = `[teraz: ${nowInTrip(trip.timezone)} · pyta: ${user.name}]\n${message}`
  // Fakty dnia idą tylko w to jedno pytanie; w historii zostaje samo pytanie (stare prognozy
  // byłyby śmieciem, za który płacimy przy każdej kolejnej turze).
  let facts = ''
  let conversation: string
  try {
    if (!conversationId) {
      const [created] = await db
        .insert(aiConversations)
        .values({ tripId, title: conversationTitle(message), createdBy: user.id })
        .returning({ id: aiConversations.id })
      if (!created) throw new Error('nie udało się zacząć rozmowy')
      conversationId = created.id
    }
    conversation = conversationId
    run.conversationId = conversation
    doc = await loadTripDoc(tripId)
    context = await tripContextFor(trip, doc)
    const live = eq(aiMessages.conversationId, conversation)
    const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(aiMessages).where(live)
    const total = count?.n ?? 0
    const skip = Math.max(0, Math.floor((total - HISTORY_STEP) / HISTORY_STEP) * HISTORY_STEP)
    const rows = await db
      .select({
        role: aiMessages.role,
        content: aiMessages.content,
        proposals: aiMessages.proposals,
        changes: aiMessages.changes,
        decisions: aiMessages.decisions,
      })
      .from(aiMessages)
      .where(live)
      .orderBy(...chronological)
      .offset(skip)
    // Decyzje osób dopisane do odpowiedzi: zapisany opis propozycji mówi tylko „czekają na decyzję”.
    history = rows.map((r) => {
      const note = decisionsNote(r.proposals, r.changes, r.decisions)
      return {
        role: r.role,
        content: note ? [...r.content, { type: 'text', text: note }] : r.content,
      }
    })
    // Ucięta historia musi zaczynać się od pytania.
    while (history[0]?.role === 'assistant') history.shift()
    const [row] = await db
      .insert(aiMessages)
      .values({
        tripId,
        conversationId: conversation,
        userId: user.id,
        role: 'user',
        content: [{ type: 'text', text: prompt }],
        text: message,
        createdAt: new Date(),
      })
      .returning({ id: aiMessages.id })
    questionId = row?.id
    await touch(conversation)
  } catch (error) {
    endRun(tripId, run)
    throw error
  }
  const turn: Param[] = [{ role: 'user', content: [{ type: 'text', text: prompt }] }]

  const encoder = new TextEncoder()
  let connected = true
  const stream = new ReadableStream({
    start(controller) {
      // Po zamknięciu czatu zapis do strumienia rzuca błędem — odpowiedź liczy się dalej.
      const send = (event: string, data: unknown) => {
        if (!connected) return
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          connected = false
        }
      }
      const ping = setInterval(() => {
        if (!connected) return
        try {
          controller.enqueue(encoder.encode(': ping\n\n'))
        } catch {
          connected = false
        }
      }, PING_MS)
      send('conversation', { id: conversation })
      void answerInBackground(send).finally(() => {
        clearInterval(ping)
        if (!connected) return
        try {
          controller.close()
        } catch {}
      })
    },
    cancel() {
      connected = false
    },
  })

  async function answerInBackground(send: (event: string, data: unknown) => void) {
    let answer = ''
    const sources = new Map<string, string>()
    const proposed: CardProposal[] = []
    const changed: CardChange[] = []
    const signal = run.controller.signal
    let current: ReturnType<ReturnType<typeof anthropic>['beta']['messages']['stream']> | undefined
    let failure: unknown
    try {
      // Pogoda i dojazdy dopiero tutaj: strumień już idzie, więc czekanie na Open-Meteo widać jako
      // stan, a nie jako ciszę przed odpowiedzią. W treść pytania, nie w prompt systemowy (cache).
      send('status', { text: 'sprawdzam pogodę i dojazdy…' })
      // „Dziś” w strefie wyjazdu, nie serwera (UTC) — inaczej koło północy fakty dotyczą złego dnia.
      const today = Temporal.Now.plainDateISO(
        (trip as NonNullable<typeof trip>).timezone,
      ).toString()
      facts = await dayFacts(trip as NonNullable<typeof trip>, readCards(doc), today).catch(
        () => '',
      )
      if (facts) {
        const first = turn[0] as Param & { content: { type: 'text'; text: string }[] }
        first.content = [{ type: 'text', text: `${prompt}\n\n${facts}` }]
      }
      // Wejście rundy szacujemy z długości tekstu (ok. 3 znaki na token po polsku, z zapasem), a po
      // każdej rundzie z tego, co policzyło API, plus miejsce na wynik narzędzia (np. PDF biletu).
      // Stałe 30 tys. tokenów nie wystarczało przy długiej historii i odczytanych plikach.
      let inputEstimate = Math.ceil(
        (CHAT_INSTRUCTIONS.length +
          context.length +
          JSON.stringify(history).length +
          prompt.length +
          facts.length) /
          3,
      )
      for (let round = 0; round < MAX_ROUNDS; round++) {
        // Długie pytanie (kilka rund z wyszukiwaniem) nie przekracza limitu po cichu: każda runda
        // tylko, gdy w limicie mieści się jej najgorszy koszt.
        const worst = {
          ...WORST_CASE.chatRound,
          input_tokens: Math.max(WORST_CASE.chatRound.input_tokens, inputEstimate),
        }
        if (!(await budgetAllows(worst))) {
          const note = '\n\n_(limit AI na ten miesiąc się skończył — przerwano)_'
          answer += note
          send('text', { delta: note })
          break
        }
        const s = anthropic().beta.messages.stream(
          {
            model: AI_MODEL,
            max_tokens: 16000,
            ...fallback(),
            // Zwykłe pytania o plan nie potrzebują głębokiego rozumowania (low to też niższy
            // koszt), ale „ułóż dzień” i „plan B” to zadania wielokrokowe: kolejność, dojazdy,
            // godziny otwarcia, brak kolizji. Tam dajemy medium — takie pytania są rzadkie.
            output_config: { effort: planning ? 'medium' : 'low' },
            // Cache także historii: kolejne rundy tego pytania i następne pytania czytają ją z cache.
            cache_control: { type: 'ephemeral' },
            system: [
              { type: 'text', text: CHAT_INSTRUCTIONS },
              { type: 'text', text: context, cache_control: { type: 'ephemeral' } },
            ],
            tools: [...CHAT_TOOLS],
            messages: [
              ...(history.map((h) => ({ role: h.role, content: h.content })) as Param[]),
              ...turn,
            ],
          },
          { signal },
        )
        current = s
        s.on('text', (delta) => {
          answer += delta
          send('text', { delta })
        })
        const msg = await s.finalMessage()
        current = undefined
        await recordUsage({ userId: user.id, kind: 'chat', model: msg.model, usage: msg.usage })
        inputEstimate =
          msg.usage.input_tokens +
          (msg.usage.cache_read_input_tokens ?? 0) +
          (msg.usage.cache_creation_input_tokens ?? 0) +
          msg.usage.output_tokens +
          TOOL_RESULT_TOKENS
        for (const block of msg.content) {
          if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
            for (const r of block.content) sources.set(r.url, r.title)
          }
        }
        turn.push({
          role: 'assistant',
          content: msg.content as Anthropic.Beta.BetaContentBlockParam[],
        })

        if (msg.stop_reason === 'pause_turn') continue // długie wyszukiwanie — wznawiamy tę samą turę
        if (msg.stop_reason === 'refusal') {
          if (!answer.trim()) {
            answer = 'Nie mogę pomóc w tej sprawie.'
            send('text', { delta: answer })
          }
          break
        }
        if (msg.stop_reason !== 'tool_use') {
          if (msg.stop_reason === 'max_tokens') {
            answer += CUT_NOTE
            send('text', { delta: CUT_NOTE })
          }
          break
        }

        const calls = msg.content.filter(
          (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use',
        )
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
        for (const call of calls) {
          if (call.name === 'propose_cards') {
            const cards = normalizeProposals(call.input, trip as NonNullable<typeof trip>)
            send('status', { text: 'szukam miejsc na mapie…' })
            // Kolejno, nie równolegle: Nominatim przyjmuje jedno zapytanie na sekundę.
            for (const card of cards) {
              const location = await locate(card.place, card.address)
              if (location) card.location = location
              const destination = card.destinationName && (await locate(card.destinationName))
              if (destination) card.destination = destination
            }
            proposed.push(...cards)
            send('proposal', { cards })
            results.push({
              type: 'tool_result',
              tool_use_id: call.id,
              content: `Pokazano propozycji: ${cards.length}. Czekają na zatwierdzenie osoby — jeszcze ich nie ma w planie.`,
            })
            continue
          }
          if (call.name === 'propose_place_check') {
            const changes = normalizePlaceChecks(call.input, readCards(doc))
            changed.push(...changes)
            send('changes', { changes })
            results.push({
              type: 'tool_result',
              tool_use_id: call.id,
              content: `Pokazano sprawdzonych miejsc: ${changes.length}. Czekają na zatwierdzenie osoby.`,
            })
            continue
          }
          if (call.name === 'propose_changes') {
            const changes = normalizeChanges(
              call.input,
              readCards(doc),
              trip as NonNullable<typeof trip>,
            )
            const current = readCards(doc)
            for (const change of changes) {
              if (!change.place && !change.address) continue
              // Sam adres (bez nowej nazwy): nazwa zostaje ta z karty, inaczej adres stałby się
              // nazwą miejsca („Bastion Rybacki” → „Szentháromság tér 5…”).
              const card = current.find((c) => c.id === change.cardId)
              const name = change.place ?? (card?.location?.name || card?.title || undefined)
              const location = await locate(name, change.address)
              if (location) change.location = location
            }
            changed.push(...changes)
            send('changes', { changes })
            results.push({
              type: 'tool_result',
              tool_use_id: call.id,
              content: `Pokazano zmian: ${changes.length}. Czekają na zatwierdzenie osoby — plan jeszcze się nie zmienił.`,
            })
            continue
          }
          const id = (call.input as { id?: unknown })?.id
          if (
            call.name !== 'read_attachment' ||
            typeof id !== 'string' ||
            !attachmentInDoc(doc, id.replace(/^att:/, ''))
          ) {
            results.push({
              type: 'tool_result',
              tool_use_id: call.id,
              is_error: true,
              content: 'nie ma takiego pliku w tym wyjeździe',
            })
            continue
          }
          const file = await attachmentBlock(id.replace(/^att:/, ''), tripId)
          if ('error' in file) {
            results.push({
              type: 'tool_result',
              tool_use_id: call.id,
              is_error: true,
              content: file.error,
            })
            continue
          }
          send('status', { text: `czytam ${file.name}…` })
          results.push({ type: 'tool_result', tool_use_id: call.id, content: [file.block] })
        }
        turn.push({ role: 'user', content: results })
        // Ostatnia runda skończyła się na narzędziu: podsumowania już nie będzie.
        if (round === MAX_ROUNDS - 1) {
          answer += CUT_NOTE
          send('text', { delta: CUT_NOTE })
          break
        }
        if (answer && !answer.endsWith('\n')) {
          answer += '\n\n'
          send('text', { delta: '\n\n' })
        }
      }
    } catch (error) {
      failure = error
      // Przerwana runda też kosztuje: zapisujemy zużycie z tego, co już przyszło.
      const partial = current?.currentMessage
      if (partial)
        await recordUsage({
          userId: user.id,
          kind: 'chat',
          model: partial.model,
          usage: partial.usage,
        }).catch(() => {})
      if (!signal.aborted) console.warn('[ai] czat', String(error))
    }

    const stopped = signal.aborted
    try {
      if (failure && !answer.trim() && !proposed.length && !changed.length) {
        // Nic nie przyszło: pytanie znika z historii, żeby „ponów” go nie dublowało.
        if (questionId) await db.delete(aiMessages).where(eq(aiMessages.id, questionId))
        // Nowa rozmowa bez żadnej wiadomości nie zostaje w historii.
        await db
          .delete(aiConversations)
          .where(
            and(
              eq(aiConversations.id, conversation),
              sql`not exists (select 1 from ${aiMessages} where ${aiMessages.conversationId} = ${conversation})`,
            ),
          )
        send('error', { message: errorMessage(failure, stopped), retry: !stopped })
        return
      }
      const text =
        (answer.trim() || '(brak odpowiedzi)') +
        (failure ? `\n\n_(${errorMessage(failure, stopped)})_` : '')
      const list = [...sources].map(([url, title]) => ({ url, title })).slice(0, 8)
      const summary = proposalsSummary(proposed, changed)
      const [saved] = await db
        .insert(aiMessages)
        .values({
          tripId,
          conversationId: conversation,
          userId: null,
          role: 'assistant',
          content: [{ type: 'text', text: summary ? `${text}\n\n${summary}` : text }],
          text,
          sources: list,
          proposals: proposed,
          changes: changed,
          createdAt: new Date(),
        })
        .returning({ id: aiMessages.id })
      await touch(conversation)
      // Czat zamknięty, a odpowiedź dokończyła się w tle: inaczej nikt o niej nie wie, dopóki go nie
      // otworzy. Push tylko do osoby, która pytała, i tylko gdy nie czyta już strumienia.
      if (!connected && !stopped && (await getAiPushEnabled().catch(() => false))) {
        await sendPush(
          { userIds: [user.id] },
          {
            title: 'AI odpowiedziało',
            body: message.length > 80 ? `${message.slice(0, 80)}…` : message,
            url: `/trips/${tripId}/list`,
            tag: `ai-${tripId}`,
          },
        ).catch(() => {})
      }
      send('done', {
        id: saved?.id,
        questionId,
        sources: list,
        stopped,
        budget: { spent: await spentThisMonthPln(), limit: MONTHLY_BUDGET_PLN },
      })
    } catch (error) {
      console.warn('[ai] czat zapis', String(error))
      send('error', { message: 'nie udało się zapisać odpowiedzi', retry: true })
    } finally {
      endRun(tripId, run)
    }
  }

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    },
  })
}
