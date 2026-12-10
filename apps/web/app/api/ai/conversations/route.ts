import { aiConversations, aiMessages, and, desc, eq, getDb, inArray, users } from '@planer/core/db'
import { activeRun } from '@/lib/ai/chat-runs'
import { undecided } from '@/lib/ai/conversation-title'
import { getCurrentUser } from '@/lib/auth/user'
import { getTrip } from '@/lib/trips'

/** Historia rozmów wyjazdu: od ostatnio używanej, z liczbą wiadomości i propozycji bez decyzji. */
export async function GET(request: Request) {
  await getCurrentUser()
  const tripId = new URL(request.url).searchParams.get('tripId') ?? ''
  if (!(await getTrip(tripId)))
    return Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })
  const db = getDb()
  const conversations = await db
    .select({
      id: aiConversations.id,
      title: aiConversations.title,
      createdAt: aiConversations.createdAt,
      updatedAt: aiConversations.updatedAt,
      author: users.name,
    })
    .from(aiConversations)
    .leftJoin(users, eq(users.id, aiConversations.createdBy))
    .where(eq(aiConversations.tripId, tripId))
    .orderBy(desc(aiConversations.updatedAt))
  const ids = conversations.map((c) => c.id)
  // Wiadomości są krótką listą na wyjazd, więc liczymy w JS zamiast w SQL po jsonb.
  const rows = ids.length
    ? await db
        .select({
          conversationId: aiMessages.conversationId,
          proposals: aiMessages.proposals,
          changes: aiMessages.changes,
          decisions: aiMessages.decisions,
        })
        .from(aiMessages)
        .where(inArray(aiMessages.conversationId, ids))
    : []
  return Response.json({
    conversations: conversations.map((c) => {
      const own = rows.filter((r) => r.conversationId === c.id)
      return { ...c, messages: own.length, open: undecided(own) }
    }),
  })
}

/** Usunięcie rozmowy z historii razem z wiadomościami — nieodwracalne (okno potwierdzenia). */
export async function DELETE(request: Request) {
  await getCurrentUser()
  const params = new URL(request.url).searchParams
  const tripId = params.get('tripId') ?? ''
  const id = params.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: 'zła rozmowa' }, { status: 400 })
  if (!(await getTrip(tripId)))
    return Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })
  if (activeRun(tripId)?.conversationId === id)
    return Response.json({ error: 'poczekaj, aż AI skończy odpowiadać' }, { status: 409 })
  await getDb()
    .delete(aiConversations)
    .where(and(eq(aiConversations.id, id), eq(aiConversations.tripId, tripId)))
  return Response.json({ ok: true })
}
