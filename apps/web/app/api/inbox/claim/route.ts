import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/user'
import { confirmInbox, pendingInbox } from '@/lib/inbox'
import { getTrip } from '@/lib/trips'

// Udostępnione miejsca czekające na wyjazd — odbiera je otwarty wyjazd i robi z nich pomysły.
// Dwa kroki: GET pobiera, telefon tworzy karty (id `inbox-<id>`, więc dwa telefony naraz dają tę
// samą kartę), POST potwierdza. Bez potwierdzenia miejsce przyjdzie znowu, a nie zginie.

async function tripOf(request: Request) {
  await getCurrentUser()
  const tripId = new URL(request.url).searchParams.get('tripId') ?? ''
  return (await getTrip(tripId)) ? tripId : undefined
}

const notFound = () => Response.json({ error: 'nie ma takiego wyjazdu' }, { status: 404 })

export async function GET(request: Request) {
  const tripId = await tripOf(request)
  if (!tripId) return notFound()
  return Response.json(await pendingInbox(tripId))
}

const Confirm = z.object({ ids: z.array(z.string().uuid()).max(200) })

export async function POST(request: Request) {
  const tripId = await tripOf(request)
  if (!tripId) return notFound()
  const body = Confirm.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'złe dane' }, { status: 400 })
  await confirmInbox(tripId, body.data.ids)
  return Response.json({ ok: true })
}
