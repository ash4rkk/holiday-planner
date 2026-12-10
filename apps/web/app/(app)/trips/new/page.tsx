import { isIsoDate } from '@planer/core'
import { TopBar } from '@/components/top-bar'
import { TripForm } from '@/components/trips/trip-form'
import { Island } from '@/components/ui'
import { createTrip } from '../actions'

export default async function NewTripPage({ searchParams }: PageProps<'/trips/new'>) {
  // „+ wyjazd” przy urlopie na osi wyjazdów podaje jego daty.
  const { start, end } = await searchParams
  const dates = {
    ...(isIsoDate(start) && { start }),
    ...(isIsoDate(end) && { end }),
  }
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-1">
      <TopBar title="nowy wyjazd" back={{ href: '/trips', label: 'wróć do wyjazdów' }} />
      <Island className="p-4">
        <TripForm action={createTrip} submitLabel="utwórz wyjazd" dates={dates} />
      </Island>
    </main>
  )
}
