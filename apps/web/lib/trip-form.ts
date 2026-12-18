import { isIsoDate } from '@planer/core'
import { hasFlag } from 'country-flag-icons'
import { z } from 'zod'

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export type TripFormState = {
  errors?: Partial<
    Record<
      | 'title'
      | 'startDate'
      | 'endDate'
      | 'currencies'
      | 'country'
      | 'timezone'
      | 'travelBufferMin'
      | 'travelers',
      string
    >
  >
  values?: Record<string, string>
}

const optionalDate = z
  .string()
  .trim()
  .transform((v) => v || undefined)
  .refine((v) => v === undefined || isIsoDate(v), 'nieprawidłowa data')

export const tripSchema = z
  .object({
    title: z.string().trim().min(1, 'podaj nazwę').max(100, 'najwyżej 100 znaków'),
    startDate: optionalDate,
    endDate: optionalDate,
    // „eur, CHF” → ['EUR', 'CHF']; PLN jest zawsze, więc go pomijamy.
    currencies: z
      .string()
      .transform((v) =>
        [
          ...new Set(
            v
              .toUpperCase()
              .split(/[\s,;]+/)
              .filter(Boolean),
          ),
        ].filter((c) => c !== 'PLN'),
      )
      .refine(
        (list) => list.every((c) => /^[A-Z]{3}$/.test(c)),
        'kody walut po 3 litery, np. EUR, CHF',
      ),
    // Kraj (kod ISO, np. PT) — tylko kody, dla których mamy flagę; puste = brak.
    country: z
      .string()
      .trim()
      .toUpperCase()
      .transform((v) => v || null)
      .refine((v) => v === null || (/^[A-Z]{2}$/.test(v) && hasFlag(v)), 'nieznany kraj'),
    // Strefa miejsca wyjazdu (godziny kart i przypomnienia), np. Europe/Rome.
    timezone: z
      .string()
      .trim()
      .transform((v) => v || 'Europe/Warsaw')
      .refine(isTimeZone, 'nieznana strefa czasowa, np. Europe/Rome'),
    travelMode: z.enum(['transit', 'walk', 'drive']).catch('transit'),
    travelBufferMin: z.coerce.number().int('pełne minuty').min(0, 'od 0').max(120, 'do 120 minut'),
    // Podróżni: kwoty „na osobę” liczą się w sumach razy tyle.
    travelers: z.coerce.number().int('pełna liczba').min(1, 'co najmniej 1').max(50, 'najwyżej 50'),
  })
  .refine((t) => !t.endDate || t.startDate, {
    path: ['startDate'],
    message: 'podaj też datę początku',
  })
  .refine((t) => !t.startDate || !t.endDate || t.endDate >= t.startDate, {
    path: ['endDate'],
    message: 'koniec przed początkiem',
  })

export function parseTripForm(form: FormData) {
  const raw = {
    title: String(form.get('title') ?? ''),
    startDate: String(form.get('startDate') ?? ''),
    endDate: String(form.get('endDate') ?? ''),
    currencies: String(form.get('currencies') ?? ''),
    country: String(form.get('country') ?? ''),
    timezone: String(form.get('timezone') ?? ''),
    travelMode: String(form.get('travelMode') ?? 'transit'),
    travelBufferMin: String(form.get('travelBufferMin') ?? '10'),
    travelers: String(form.get('travelers') ?? '2'),
  }
  const parsed = tripSchema.safeParse(raw)
  if (parsed.success) return { ok: true as const, data: parsed.data }
  const errors: NonNullable<TripFormState['errors']> = {}
  for (const issue of parsed.error.issues) {
    const key = issue.path[0] as keyof typeof errors
    errors[key] ??= issue.message
  }
  return { ok: false as const, state: { errors, values: raw } satisfies TripFormState }
}
