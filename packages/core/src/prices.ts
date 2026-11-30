import type { Amount } from './amounts'

// Ceny opisane słowami („bilet ok. 3 000–4 000 HUF (przybl.)”) → kwota karty w składni `/+`. AI
// wpisywało je w treść, zanim karty miały pole kwoty, więc nie liczyły się w sumach dnia i wyjazdu.
// Tu jest tylko rozpoznawanie; przepisywanie kart robi skrypt (apps/web/scripts).

const UNITS: Record<string, string> = {
  huf: 'HUF',
  ft: 'HUF',
  eur: 'EUR',
  '€': 'EUR',
  pln: 'PLN',
  zł: 'PLN',
  zl: 'PLN',
  czk: 'CZK',
  chf: 'CHF',
  usd: 'USD',
  $: 'USD',
  gbp: 'GBP',
  '£': 'GBP',
}

const NUM = String.raw`\d{1,3}(?:[   ]\d{3})+|\d+(?:[.,]\d{1,2})?`
// „ok.”, „około”, „orientacyjnie”, „szacunkowo” przed kwotą zabieramy razem z nią: widełki same
// mówią, że to przybliżenie.
const LEAD = String.raw`(?:(?:ok\.|około|orientacyjnie|szacunkowo)\s+)?`
// Waluta jest obowiązkowa — bez niej „Czas: 15–30 min” albo „zwykle 10–18” wyglądałyby jak cena.
const UNIT = String.raw`(?:\s?(HUF|Ft|EUR|PLN|CZK|CHF|USD|GBP|€|zł|zl|\$|£))`
// Ogon do zabrania razem z kwotą: „/os.”, „(przybl.)”, „(ok.)”.
const TAIL = String.raw`(?:\s?/\s?os\.?|\s?(?:na|za)\s+os\.?)?(?:\s*\((?:przybl\.?|ok\.?)\))?`

const PRICE = new RegExp(String.raw`${LEAD}(${NUM})(?:\s*[-–—]\s*(${NUM}))?${UNIT}${TAIL}`, 'i')

const value = (raw: string) => Number(raw.replace(/[   ]/g, '').replace(',', '.'))

export type FoundPrice = {
  amount: Amount
  /** Zakres w tekście do podmiany na składnię `/+` (razem z „ok.” i „(przybl.)”). */
  start: number
  end: number
  /** Cena była podana na osobę — w karcie kwota zostaje taka, jaka była w tekście. */
  perPerson: boolean
}

/**
 * Pierwsza cena w zdaniu albo `undefined`. „za darmo”, „wstęp wolny” i godziny bez waluty nie są
 * ceną. Z dwóch cen w jednym zdaniu bierzemy pierwszą — zwykle to wejście, a nie dodatek.
 */
export function priceInText(text: string): FoundPrice | undefined {
  const m = PRICE.exec(text)
  if (!m || m.index === undefined) return undefined
  const low = value(m[1] as string)
  const high = m[2] === undefined ? undefined : value(m[2])
  if (!Number.isFinite(low) || low <= 0) return undefined
  const currency = UNITS[(m[3] as string).toLowerCase()]
  if (!currency) return undefined
  const amount: Amount =
    high !== undefined && Number.isFinite(high) && high > 0 && high !== low
      ? { value: Math.min(low, high), currency, max: Math.max(low, high) }
      : { value: low, currency }
  return {
    amount,
    start: m.index,
    end: m.index + m[0].length,
    perPerson: /os\.?$/i.test(m[0].trim()),
  }
}
