import { readPacking } from '@planer/core'
import { desc, eq, getDb, ne, tripDocs, trips } from '@planer/core/db'
import * as Y from 'yjs'
import { getCurrentUser } from '@/lib/auth/user'
import { isUuid } from '@/lib/leave'

/** Listy pakowania z innych wyjazdów (najnowsze najpierw) — do skopiowania jako punkt wyjścia. */
export async function GET(request: Request) {
  await getCurrentUser()
  const tripId = new URL(request.url).searchParams.get('tripId')
  // Bez poprawnego id nic nie wykluczamy — pusty napis w `ne` na kolumnie uuid to błąd Postgresa.
  const rows = await getDb()
    .select({ id: trips.id, title: trips.title, startDate: trips.startDate, state: tripDocs.state })
    .from(tripDocs)
    .innerJoin(trips, eq(trips.id, tripDocs.tripId))
    .where(isUuid(tripId) ? ne(trips.id, tripId) : undefined)
    .orderBy(desc(trips.startDate))
  return Response.json({ sources: packingSources(rows) })
}

/** Listy z dokumentów wyjazdów; uszkodzony dokument jednego wyjazdu nie psuje całej odpowiedzi. */
function packingSources(
  rows: { id: string; title: string; startDate: string | null; state: Uint8Array }[],
) {
  return rows.flatMap(({ id, title, startDate, state }) => {
    const doc = new Y.Doc()
    try {
      Y.applyUpdate(doc, state)
      const items = readPacking(doc)
      return items.length ? [{ tripId: id, title, startDate, items }] : []
    } catch {
      return []
    } finally {
      doc.destroy()
    }
  })
}
