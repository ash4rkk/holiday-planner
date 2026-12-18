import type { CardSnapshot } from './cards'

// Kwoty w treści kart: `/+300` (PLN), `/+50EUR`, `/+50 €`, `/+12,50 chf`. Kwoty z jednej karty się
// sumują; sumy dnia i wyjazdu w PLN i walucie głównej wyjazdu po kursie NBP z daty karty.
// Nic z tego nie jest zapisywane — liczy się z treści przy każdym odczycie.

/**
 * Kwota karty. `max` to górna granica widełek (`/+3000-4000 HUF`) — ceny wstępu i posiłków znamy
 * często tylko z grubsza. `value` zostaje dolną granicą, więc kod, który o widełkach nie wie,
 * liczy ostrożnie zamiast się wywracać.
 */
export type Amount = {
  value: number
  currency: string
  max?: number
  /**
   * Kwota na osobę (`/+20 EUR/os`, ADR 0001): sumy wyjazdu mnożą ją przez podróżnych. Bez znacznika
   * kwota jest za całość — stare karty liczą się bez zmian.
   */
  perPerson?: true
}

// „ft” to forint: Budapeszt liczy w tysiącach, a HUF i Ft są na biletach wymiennie.
const SYMBOLS: Record<string, string> = {
  zł: 'PLN',
  zl: 'PLN',
  ft: 'HUF',
  '€': 'EUR',
  $: 'USD',
  '£': 'GBP',
}

// Waluta: symbol albo trzy litery, ale nie początek zwykłego słowa („/+300 obiad” to 300 PLN).
// Warunek „nie słowo” dotyczy tylko waluty — sama liczba się nie skraca („/+900Hotel” to 900, nie 90).
// Liczba: grupy tysięcy po spacji/kropce („1 200”, „1.200,50”) albo zwykła z groszami („12,50”).
// Bez ucinania: „/+1.234” to 1234, nie 1 z resztą „.234” w tekście.
const NUM = String.raw`\d{1,3}(?:[ \u00a0\u202f.]\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?`
const END = String.raw`(?![\d]|[.,]\d)`
// Widełki: druga liczba po dywizie albo półpauzie („/+3000-4000 HUF”, „/+3 000 – 4 000 Ft”);
// waluta na końcu, raz dla obu granic. Na końcu opcjonalnie „/os” albo „/ os.” — kwota na osobę
// („os” bez ukośnika to zwykłe słowo, „/osoba” też nie jest znacznikiem).
const AMOUNT = new RegExp(
  String.raw`\/\+(${NUM})${END}(?:\s?[-–—]\s?(${NUM})${END})?(?:\s?(zł|zl|ft|€|\$|£|[a-z]{3})(?![a-ząćęłńóśźż]))?(?:\s?\/\s?(os)\.?(?![a-ząćęłńóśźż]))?`,
  'gi',
)

/** Wartość liczby z kwoty: grupy tysięcy bez separatorów, przecinek dziesiętny jako kropka. */
const amountValue = (num: string) =>
  Number(
    /^\d{1,3}(?:[ \u00a0\u202f.]\d{3})+/.test(num)
      ? num.replace(/[ \u00a0\u202f.]/g, '').replace(',', '.')
      : num.replace(',', '.'),
  )

// Trzy litery to waluta tylko wtedy, gdy to kod ISO: pisany WIELKIMI literami dowolny, małymi tylko
// popularne waluty podróży. Inaczej polskie słowo („/+120 dla dwojga”, „nad morzem” = NAD, „sos”)
// stawało się walutą bez kursu, a podgląd karty gubił to słowo.
const COMMON = new Set(
  'PLN EUR USD GBP CHF CZK HUF NOK SEK DKK ISK RON BGN TRY JPY CNY CAD AUD NZD THB AED ILS MAD MXN BRL INR KRW SGD HKD UAH GEL ALL RSD BAM MKD MDL ZAR EGP'.split(
    ' ',
  ),
)
let iso: Set<string> | undefined
const isIsoCurrency = (code: string) => {
  try {
    iso ??= new Set(Intl.supportedValuesOf('currency'))
  } catch {
    return COMMON.has(code)
  }
  return iso.has(code)
}

/** Waluta z dopisku po kwocie albo undefined (wtedy to zwykłe słowo, a kwota jest w PLN). */
function currencyOf(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const symbol = SYMBOLS[raw.toLowerCase()]
  if (symbol) return symbol
  const code = raw.toUpperCase()
  if (!isIsoCurrency(code)) return undefined
  return raw === code || COMMON.has(code) ? code : undefined
}

export function parseAmounts(text: string): Amount[] {
  return amountSpans(text).map((s) => s.amount)
}

/** Ta sama kwota: wartość, widełki, waluta i „na osobę” (kwota na osobę ≠ za całość). */
export const sameAmount = (a: Amount, b: Amount) =>
  a.value === b.value &&
  a.currency === b.currency &&
  a.max === b.max &&
  Boolean(a.perPerson) === Boolean(b.perPerson)

/**
 * Kwoty z miejscem w tekście (`start`–`end`), żeby dało się podmienić dokładnie jedną. Słowo, które
 * nie jest walutą („/+120 dla dwojga”), nie należy do kwoty.
 */
export function amountSpans(text: string): { amount: Amount; start: number; end: number }[] {
  const out: { amount: Amount; start: number; end: number }[] = []
  for (const m of text.matchAll(AMOUNT)) {
    const first = amountValue(m[1] as string)
    if (!Number.isFinite(first) || first <= 0) continue
    const currency = currencyOf(m[3]) ?? 'PLN'
    // Znacznik po zwykłym słowie („/+120 dla/os”) nie dotyczy kwoty.
    const perPerson = Boolean(m[4]) && (!m[3] || Boolean(currencyOf(m[3])))
    const second = m[2] ? amountValue(m[2]) : undefined
    // Odwrócone widełki („/+4000-3000”) czytamy od mniejszej; równe granice to zwykła kwota.
    const range = second !== undefined && Number.isFinite(second) && second > 0 && second !== first
    const whole = m[0]
    const start = m.index
    const word = m[3] && !currencyOf(m[3]) ? whole.lastIndexOf(m[3]) : -1
    const end = start + (word >= 0 ? whole.slice(0, word).trimEnd().length : whole.length)
    out.push({
      amount: {
        value: range ? Math.min(first, second) : first,
        currency,
        ...(range && { max: Math.max(first, second) }),
        ...(perPerson && { perPerson: true as const }),
      },
      start,
      end,
    })
  }
  return out
}

/** Tekst bez składni kwot: kwotę pokazuje plakietka karty, więc podgląd jej nie powtarza. */
export function withoutAmounts(text: string): string {
  return text
    .replace(AMOUNT, (whole, _lo: string, _hi: string | undefined, raw?: string) =>
      // Słowo, które nie jest walutą, zostaje w tekście („/+120 dla dwojga” → „dla dwojga”).
      // Waluta jest na końcu dopasowania, więc tyle znaków z końca to właśnie to słowo.
      raw && !currencyOf(raw) ? whole.slice(whole.lastIndexOf(raw)) : '',
    )
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Dolna i górna granica kwoty (bez widełek obie te same). */
export const lowOf = (a: Amount) => a.value
export const highOf = (a: Amount) => a.max ?? a.value
/** Środek widełek — tam, gdzie musi być jedna liczba (wykres wydatków, push). */
export const midOf = (a: Amount) => (a.max === undefined ? a.value : round2((a.value + a.max) / 2))

/**
 * Suma per waluta, w kolejności pierwszego wystąpienia; widełki sumują się granica do granicy.
 * Kwoty na osobę sumują się osobno od kwot za całość („25 € / os. + 10 €”).
 */
export function sumByCurrency(amounts: Amount[]): Amount[] {
  const sums = new Map<
    string,
    { currency: string; perPerson: boolean; low: number; high: number }
  >()
  for (const a of amounts) {
    const key = `${a.currency}${a.perPerson ? '/os' : ''}`
    const at = sums.get(key) ?? { currency: a.currency, perPerson: !!a.perPerson, low: 0, high: 0 }
    sums.set(key, { ...at, low: round2(at.low + lowOf(a)), high: round2(at.high + highOf(a)) })
  }
  return [...sums.values()].map((s) => ({
    currency: s.currency,
    value: s.low,
    ...(s.high > s.low && { max: s.high }),
    ...(s.perPerson && { perPerson: true as const }),
  }))
}

/** Ilu podróżnych liczymy: co najmniej jedna osoba, pełna liczba. */
const headcount = (travelers: number) => Math.max(1, Math.floor(travelers))

/** Kwota za wszystkich podróżnych: na osobę × podróżni, za całość bez zmian. */
export function forTravelers(a: Amount, travelers: number): Amount {
  if (!a.perPerson) return a
  const n = headcount(travelers)
  return {
    value: round2(a.value * n),
    currency: a.currency,
    ...(a.max !== undefined && { max: round2(a.max * n) }),
  }
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/** Kurs: ile PLN za 1 jednostkę waluty w danym dniu (PLN → 1). Brak kursu → undefined. */
export type RateLookup = (currency: string, date: string) => number | undefined

export type Totals = {
  /** Suma w PLN (tylko kwoty, dla których znamy kurs); przy widełkach dolna granica. */
  pln: number
  /** Górna granica sumy w PLN — tylko gdy jakakolwiek kwota była widełkami. */
  plnMax?: number
  /** Suma w walucie głównej wyjazdu (undefined, gdy główną jest PLN albo brak jej kursu). */
  main?: Amount
  /** Kwoty bez kursu (np. nieznana waluta) — pokazywane osobno. */
  unconverted: Amount[]
}

/**
 * Sumy kart w PLN i walucie głównej. Kurs z daty karty; karty bez daty i daty z przyszłości —
 * kurs z dzisiaj (`today`), bo NBP nie publikuje kursów naprzód. Kwoty na osobę liczą się razy
 * `travelers` (podróżni wyjazdu).
 */
export function totals(
  cards: Pick<CardSnapshot, 'amounts' | 'date' | 'deletedAt' | 'skipped'>[],
  rate: RateLookup,
  today: string,
  mainCurrency: string,
  travelers: number,
): Totals {
  let pln = 0
  let plnHigh = 0
  const unconverted: Amount[] = []
  for (const card of cards) {
    if (card.deletedAt || card.skipped) continue
    const date = card.date && card.date <= today ? card.date : today
    for (const a of (card.amounts ?? []).map((x) => forTravelers(x, travelers))) {
      const r = a.currency === 'PLN' ? 1 : rate(a.currency, date)
      if (r === undefined) unconverted.push(a)
      else {
        pln += lowOf(a) * r
        plnHigh += highOf(a) * r
      }
    }
  }
  pln = round2(pln)
  plnHigh = round2(plnHigh)
  const range = plnHigh > pln
  const mainRate = mainCurrency === 'PLN' ? undefined : rate(mainCurrency, today)
  return {
    pln,
    ...(range && { plnMax: plnHigh }),
    main: mainRate
      ? {
          currency: mainCurrency,
          value: round2(pln / mainRate),
          ...(range && { max: round2(plnHigh / mainRate) }),
        }
      : undefined,
    unconverted: sumByCurrency(unconverted),
  }
}

/** Suma wyjazdu w PLN na jedną osobę (suma ÷ podróżni), z widełkami, gdy suma je ma. */
export function perPersonOf(t: Pick<Totals, 'pln' | 'plnMax'>, travelers: number): Amount {
  const n = headcount(travelers)
  return {
    value: round2(t.pln / n),
    currency: 'PLN',
    ...(t.plnMax !== undefined && { max: round2(t.plnMax / n) }),
  }
}

function withCurrency(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('pl-PL', {
      style: 'currency',
      currency,
      minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(value)
  } catch {
    return `${value.toLocaleString('pl-PL')} ${currency}`
  }
}

/** Sama liczba, bez waluty — dolna granica widełek. */
const plainNumber = (value: number) =>
  value.toLocaleString('pl-PL', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })

/**
 * „300 zł”, a dla widełek „3 000–4 000 HUF” (waluta raz, przy górnej granicy); kwota na osobę
 * z dopiskiem „ / os.”.
 */
export function formatAmount({ value, currency, max, perPerson }: Amount): string {
  const text =
    max === undefined || max <= value
      ? withCurrency(value, currency)
      : `${plainNumber(value)}–${withCurrency(max, currency)}`
  return perPerson ? `${text} / os.` : text
}

/**
 * Wydatki w PLN na każdy z `days` (karty z tą datą; karty bez daty i spoza listy pomijamy).
 * Widełki wchodzą środkiem — słupek musi być jedną liczbą.
 */
export function spendingByDay(
  cards: Pick<CardSnapshot, 'amounts' | 'date' | 'deletedAt' | 'skipped'>[],
  rate: RateLookup,
  today: string,
  days: string[],
  travelers: number,
): number[] {
  return days.map((day) => {
    const t = totals(
      cards.filter((c) => c.date === day),
      rate,
      today,
      'PLN',
      travelers,
    )
    return t.plnMax === undefined ? t.pln : round2((t.pln + t.plnMax) / 2)
  })
}
