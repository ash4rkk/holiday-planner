import { CARD_TYPES } from '@planer/core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/user'
import { addToInbox, inboxItemByClientKey, withdrawFromInbox } from '@/lib/inbox'
import { resolvePlace } from '@/lib/maps-resolve'
import { tripArea, tripPlace } from '@/lib/trip-place'
import { getTrip } from '@/lib/trips'

const body = z.object({
  tripId: z.string(),
  title: z.string().max(500).optional(),
  text: z.string().max(4000).optional(),
  url: z.string().max(2000).optional(),
  note: z.string().max(1000).optional(),
  clientKey: z.string().max(64).optional(),
  type: z.enum(CARD_TYPES).optional(),
  // Miejsce rozwinięte już na ekranie udostępniania (podgląd z mapą) — bez drugiego rozwijania,
  // czyli bez drugiego zapytania do Google Places.
  place: z
    .object({
      name: z.string().min(1).max(500),
      address: z.string().max(500).optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
      mapsUrl: z.string().max(2000).optional(),
      otherUrl: z.string().max(2000).optional(),
    })
    .optional(),
})

/** Udostępnione miejsce czeka tu na wyjazd (z ekranu /share lub z kolejki offline); otwarty wyjazd robi z niego pomysł. */
export async function POST(request: Request) {
  const user = await getCurrentUser()
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'nieprawidłowe dane' }, { status: 400 })
  const { tripId, note, clientKey, type, place: resolved, ...shared } = parsed.data
  const trip = await getTrip(tripId)
  if (!trip) return Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })
  // Ponowienie z kolejki offline: wpis już jest, więc bez Google Places i AI drugi raz.
  const existing = clientKey ? await inboxItemByClientKey(clientKey) : undefined
  if (existing) return Response.json(existing)
  const place =
    resolved ??
    (await resolvePlace(shared, {
      userId: user.id,
      profile: user.name,
      near: tripArea(trip),
      nearAt: await tripPlace(trip),
    }))
  const item = await addToInbox({
    tripId,
    place,
    note,
    cardType: type,
    createdBy: user.id,
    clientKey,
  })
  revalidatePath(`/trips/${tripId}`, 'layout')
  return Response.json(item)
}

/** „Cofnij” na ekranie udostępniania: 409, gdy miejsce zdążyło już trafić do pomysłów. */
export async function DELETE(request: Request) {
  await getCurrentUser()
  const clientKey = new URL(request.url).searchParams.get('clientKey') ?? ''
  if (!clientKey || clientKey.length > 64)
    return Response.json({ error: 'złe dane' }, { status: 400 })
  return (await withdrawFromInbox(clientKey))
    ? Response.json({ ok: true })
    : Response.json({ error: 'już w pomysłach' }, { status: 409 })
}
