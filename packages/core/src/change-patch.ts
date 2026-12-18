import type { CardLocation, CardSnapshot, EditableCardFields } from './cards'
import { addDays, clockMin, clockOf, daysBetween } from './dates'
import type { CardChange } from './proposals'

// Co zmiana od AI naprawdę zrobi z polami karty: nie tylko to, co AI podało, ale też skutki
// (przyjazd przesunięty razem z odjazdem, koniec noclegu przeniesiony z początkiem, cel znikający
// przy zmianie typu). Jedno miejsce dla „zastosuj”, „było → będzie” i nieaktualnej propozycji —
// osoba widzi przed zatwierdzeniem dokładnie to, co się zapisze.

/** Pole z wartością `undefined` w patchu = usuń je z karty (jak w `updateCard`). */
export type CardPatch = Partial<EditableCardFields>

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/**
 * Pola karty po zmianie `change` zastosowanej do `card` (bez treści: tytułu, linii, kwot — te
 * zmienia `applyCardChange` w tekście karty).
 */
export function changePatch(change: CardChange, card: CardSnapshot): CardPatch {
  const patch: CardPatch = {}
  if (change.date) {
    patch.date = change.date
    // Nocleg i przejazd przez noc przenosimy w całości: koniec przesuwa się o tyle samo dni,
    // inaczej nocleg 26–28 przeniesiony na 29 kończyłby się przed początkiem.
    if (card.date && card.endDate && !change.toIdeas)
      patch.endDate = addDays(card.endDate, daysBetween(card.date, change.date))
  }
  if (change.time !== undefined) patch.time = change.time ?? undefined
  const day = change.date ?? card.date
  // Typ po zmianie: karta zmieniana na transport dostaje przyjazd w tej samej zmianie.
  const transport = (change.type ?? card.type) === 'transport'
  if (transport && change.time === null && card.endTime) {
    // Bez odjazdu nie ma przyjazdu, a koniec wynikał z przyjazdu.
    patch.endTime = undefined
    patch.endDate = undefined
  } else if (transport && day) {
    if (change.endTime) {
      // Przyjazd przed odjazdem to następny dzień (nocny pociąg), inaczej ten sam — chyba że
      // przejazd trwa już kilka dni: wtedy dzień końca zostaje.
      const departure = (change.time ?? card.time) || '00:00'
      const kept = card.date && card.endDate ? daysBetween(card.date, card.endDate) : 0
      const days = kept > 1 ? kept : change.endTime < departure ? 1 : 0
      patch.endTime = change.endTime
      patch.endDate = days ? addDays(day, days) : undefined
    } else if (change.time && card.time && card.endTime && card.type === 'transport') {
      // Nowy odjazd bez nowego przyjazdu: przejazd trwa tyle samo, więc przyjazd przesuwa się o
      // tyle samo (także przez północ).
      const offset = card.date && card.endDate ? daysBetween(card.date, card.endDate) : 0
      const arrival =
        offset * 1440 + clockMin(card.endTime) + clockMin(change.time) - clockMin(card.time)
      const days = Math.floor(arrival / 1440)
      patch.endTime = clockOf(arrival - days * 1440)
      patch.endDate = days > 0 ? addDays(day, days) : undefined
    }
  }
  if (change.type) {
    patch.type = change.type
    // Z transportu na inny typ: przyjazd i cel nie mają już sensu, a koniec wynikał z przyjazdu.
    if (card.type === 'transport' && change.type !== 'transport') {
      patch.endTime = undefined
      patch.destination = undefined
      if (card.endTime) patch.endDate = undefined
    }
  }
  if (change.pinned !== undefined) patch.pinned = change.pinned
  if (change.endDate) patch.endDate = change.endDate
  const destination =
    change.destination ?? (change.destinationName ? { name: change.destinationName } : undefined)
  if (destination) patch.destination = destination
  if (change.durationMin !== undefined) patch.durationMin = change.durationMin ?? undefined
  if (change.status !== undefined) patch.status = change.status ?? undefined
  const location = locationOf(change, card)
  if (location) patch.location = location
  if (change.toIdeas) {
    patch.date = undefined
    patch.time = undefined
    patch.endDate = undefined
    patch.endTime = undefined
  }
  if (change.skip !== undefined) patch.skipped = change.skip || undefined
  if (change.opening) patch.opening = change.opening
  if (change.booking) patch.booking = change.booking
  return patch
}

/**
 * Miejsce po zmianie. Ta sama nazwa (AI dopisało tylko adres): link do Map i współrzędne karty
 * zostają. Inne miejsce: bierzemy je w całości, bo stare współrzędne wskazywałyby nie to, co nazwa.
 * Bez geokodowania (`location` puste) — sama nazwa i adres z propozycji.
 */
function locationOf(change: CardChange, card: CardSnapshot): CardLocation | undefined {
  const before = card.location
  const next =
    change.location ??
    (change.place || change.address
      ? {
          name: change.place || before?.name || card.title,
          ...(change.address && { address: change.address }),
        }
      : undefined)
  if (!next?.name) return undefined
  const same = before && plain(before.name) === plain(next.name)
  return same
    ? {
        ...(before.mapsUrl && { mapsUrl: before.mapsUrl }),
        ...(before.lat !== undefined && { lat: before.lat, lng: before.lng }),
        ...(!change.location && before.address && { address: before.address }),
        ...next,
      }
    : next
}

/** Karta tak, jak będzie wyglądać po zastosowaniu pól zmiany. */
export function patchedCard(card: CardSnapshot, patch: CardPatch): CardSnapshot {
  return { ...card, ...patch }
}
