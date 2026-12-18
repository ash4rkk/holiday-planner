import {
  type AiSource,
  addDays,
  arrivalFromText,
  CARD_TYPES,
  formatDateSpan,
  isIsoDate,
  isIsoTime,
  withoutAmounts,
} from '@planer/core'
import { z } from 'zod'
import { IMPORT_INSTRUCTIONS } from './prompts'
import type { FileBlock, TurnSpec } from './runner'

// Import AI: zdjęcie albo PDF → szkic karty. Ta sama tura i ta sama walidacja pól dla obu dróg
// (API i lokalny Claude) — trasa `/api/ai/import` tylko wybiera drogę i odpowiada telefonowi.

// Schemat odpowiedzi modelu (ustrukturyzowane wyjście; API i Agent SDK pilnują zgodnego JSON-a).
export const Extracted = z.object({
  type: z.enum(CARD_TYPES),
  title: z.string().describe('krótki tytuł karty, np. „Lot WAW → FCO” albo nazwa hotelu'),
  date: z.string().nullable().describe('YYYY-MM-DD'),
  time: z.string().nullable().describe('HH:MM; transport — godzina odjazdu'),
  end_time: z
    .string()
    .nullable()
    .describe('HH:MM; transport — godzina przyjazdu (lokalna, jak na bilecie), inne typy — null'),
  end_date: z
    .string()
    .nullable()
    .describe(
      'YYYY-MM-DD; nocleg — dzień wyjazdu, transport — dzień przyjazdu tylko gdy inny niż odjazdu',
    ),
  location_name: z.string().nullable().describe('transport — stacja lub lotnisko odjazdu'),
  location_address: z.string().nullable(),
  destination_name: z
    .string()
    .nullable()
    .describe('transport — stacja lub lotnisko przyjazdu z miastem, inne typy — null'),
  destination_address: z.string().nullable(),
  amount: z.object({ value: z.number(), currency: z.string() }).nullable(),
  details: z.array(z.object({ label: z.string(), value: z.string() })),
  notes: z.string().nullable(),
})
export type Extracted = z.infer<typeof Extracted>

export type ImportDraft = {
  type: (typeof CARD_TYPES)[number]
  title: string
  date?: string
  time?: string
  endTime?: string
  endDate?: string
  location?: { name: string; address?: string; lat?: number; lng?: number }
  destination?: { name: string; address?: string; lat?: number; lng?: number }
  amount?: { value: number; currency: string }
  details: { label: string; value: string }[]
  notes?: string
}

/** Tura importu jednego pliku. */
export function importSpec(input: {
  trip: { title: string; startDate: string | null; endDate: string | null; currencies: string[] }
  file: { name: string; block: FileBlock }
  /** „Teraz” w strefie wyjazdu. */
  now: string
  userId: string | null
  model: string
  via: AiSource
}): TurnSpec<Extracted> {
  const { trip, file } = input
  return {
    kind: 'import',
    via: input.via,
    userId: input.userId,
    model: input.model,
    effort: 'medium',
    maxTokens: 16000,
    system: [{ text: IMPORT_INSTRUCTIONS }],
    message: [
      file.block,
      {
        type: 'text',
        text: `Wyjazd: ${trip.title} (${formatDateSpan(trip.startDate, trip.endDate)}), waluty: PLN${
          trip.currencies.length ? `, ${trip.currencies.join(', ')}` : ''
        }. Teraz: ${input.now}. Plik: ${file.name}. Zamień ten dokument na kartę planu.`,
      },
    ],
    output: Extracted,
    // Bez ponowień w SDK (każde kosztuje, a kolejka w telefonie i tak ponawia) i z limitem
    // krótszym niż 100 s Cloudflare, żeby telefon dostał odpowiedź, a nie zerwane połączenie.
    // Przerwane wywołanie też kosztuje — zużycie z tego, co przyszło, zapisuje wejście do AI.
    maxRetries: 0,
    timeoutMs: 90_000,
  }
}

/** Geokoder: tekst miejsca → współrzędne albo nic. */
export type Geocode = (text: string) => Promise<{ lat?: number; lng?: number } | null>

/** Wynik modelu → szkic karty. Model trzyma się schematu, ale formaty pól sprawdzamy sami. */
export async function toDraft(
  out: Extracted,
  fileName: string,
  geocode: Geocode,
): Promise<ImportDraft> {
  const notes = withoutAmounts(out.notes ?? '')
  // Zły format = puste pole.
  const currency = out.amount?.currency.trim().toUpperCase()
  const draft: ImportDraft = {
    type: out.type,
    title: out.title.trim().slice(0, 120) || fileName,
    ...(isIsoDate(out.date) && { date: out.date }),
    ...(isIsoTime(out.time) && { time: out.time }),
    ...(isIsoDate(out.end_date) && { endDate: out.end_date }),
    ...(out.amount &&
      out.amount.value > 0 &&
      currency &&
      /^[A-Z]{3}$/.test(currency) && {
        amount: { value: Math.round(out.amount.value * 100) / 100, currency },
      }),
    // Kwota jest tylko w polu `amount`: składnia /+ w tekście weszłaby do sum drugi raz.
    details: out.details
      .map((d) => ({ label: d.label, value: withoutAmounts(d.value) }))
      .filter((d) => d.label.trim() && d.value)
      .slice(0, 12),
    ...(notes && { notes }),
  }
  if (out.type === 'transport') {
    // Przyjazd z pola, a gdy model zostawił go tylko w opisie — z tekstu („08:54 → 19:49”).
    const endTime = isIsoTime(out.end_time)
      ? out.end_time
      : arrivalFromText([...draft.details.map((d) => `${d.label}: ${d.value}`), notes].join('\n'))
    if (endTime) draft.endTime = endTime
    // Przyjazd „przed” odjazdem bez daty przyjazdu to nocny przejazd: następny dzień.
    if (endTime && draft.date && draft.time && endTime < draft.time && !draft.endDate)
      draft.endDate = addDays(draft.date, 1)
    if (draft.endDate && draft.date && draft.endDate <= draft.date) delete draft.endDate
  }
  const [location, destination] = await Promise.all([
    place(geocode, out.location_name, out.location_address),
    out.type === 'transport'
      ? place(geocode, out.destination_name, out.destination_address)
      : undefined,
  ])
  if (location) draft.location = location
  if (destination) draft.destination = destination
  return draft
}

/** Miejsce ze współrzędnymi z geokodera, żeby karta od razu miała pinezkę na Mapie. */
async function place(
  geocode: Geocode,
  rawName: string | null,
  rawAddress: string | null,
): Promise<ImportDraft['location']> {
  const name = rawName?.trim()
  if (!name) return undefined
  const address = rawAddress?.trim() || undefined
  const found = await geocode([name, address].filter(Boolean).join('\n')).catch(() => null)
  return {
    name,
    ...(address && { address }),
    ...(found?.lat !== undefined && found.lng !== undefined && { lat: found.lat, lng: found.lng }),
  }
}
