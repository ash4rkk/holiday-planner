import 'server-only'
import { and, eq, getDb, type InboxItem, inArray, inboxItems, isNull } from '@planer/core/db'
import type { ResolvedPlace } from './maps-resolve'

/** Wpis z tym clientKey, gdy już jest — ponowienie z kolejki nie rozwija linku drugi raz. */
export async function inboxItemByClientKey(clientKey: string): Promise<InboxItem | undefined> {
  const [item] = await getDb().select().from(inboxItems).where(eq(inboxItems.clientKey, clientKey))
  return item
}

/** Dodaje miejsce; ten sam clientKey (ponowienie z kolejki offline) zwraca istniejący wpis. */
export async function addToInbox(values: {
  tripId: string
  place: ResolvedPlace
  note?: string
  cardType?: string
  createdBy: string
  clientKey?: string
}): Promise<InboxItem> {
  const { place } = values
  const [created] = await getDb()
    .insert(inboxItems)
    .values({
      tripId: values.tripId,
      name: place.name,
      address: place.address,
      lat: place.lat,
      lng: place.lng,
      mapsUrl: place.mapsUrl ?? place.otherUrl,
      note: values.note || null,
      cardType: values.cardType ?? null,
      createdBy: values.createdBy,
      clientKey: values.clientKey,
    })
    .onConflictDoNothing({ target: inboxItems.clientKey })
    .returning()
  if (created) return created
  const [existing] = await getDb()
    .select()
    .from(inboxItems)
    .where(eq(inboxItems.clientKey, values.clientKey ?? ''))
  if (!existing) throw new Error('Nie udało się zapisać miejsca')
  return existing
}

/**
 * „Cofnij” zaraz po udostępnieniu: wpis znika, jeśli żaden telefon go jeszcze nie odebrał.
 * `false` = już odebrany (karta jest w pomysłach) albo go nie ma.
 */
export async function withdrawFromInbox(clientKey: string): Promise<boolean> {
  const removed = await getDb()
    .delete(inboxItems)
    .where(and(eq(inboxItems.clientKey, clientKey), isNull(inboxItems.usedAt)))
    .returning({ id: inboxItems.id })
  return removed.length > 0
}

/** Udostępnione miejsca wyjazdu, których żaden telefon jeszcze nie potwierdził. */
export async function pendingInbox(tripId: string): Promise<InboxItem[]> {
  return getDb()
    .select()
    .from(inboxItems)
    .where(and(eq(inboxItems.tripId, tripId), isNull(inboxItems.usedAt)))
    .orderBy(inboxItems.createdAt)
}

/**
 * Potwierdzenie odbioru: telefon zrobił już z miejsc karty. Dopiero teraz są „użyte” — wcześniej
 * oznaczaliśmy je przy pobraniu, więc zerwane połączenie w trakcie odpowiedzi gubiło miejsce.
 */
export async function confirmInbox(tripId: string, ids: string[]): Promise<void> {
  if (!ids.length) return
  await getDb()
    .update(inboxItems)
    .set({ usedAt: new Date() })
    .where(
      and(eq(inboxItems.tripId, tripId), inArray(inboxItems.id, ids), isNull(inboxItems.usedAt)),
    )
}
