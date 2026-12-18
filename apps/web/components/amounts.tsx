'use client'

import {
  type Amount,
  type CardSnapshot,
  formatAmount,
  perPersonOf,
  type RateLookup,
  sumByCurrency,
  todayLocal,
  totals,
} from '@planer/core'
import { Info } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cx } from '@/components/ui'
import { useCurrencyFlip } from '@/lib/use-currency-flip'
import { rateDate, useRates } from '@/lib/use-rates'

/**
 * Suma kwot karty w złotych po kursie NBP z daty karty albo `undefined`, gdy nie ma czego
 * przeliczać (wszystko już w złotych) albo brakuje kursu którejś waluty — wtedy lepiej nie
 * pokazywać sumy, która czegoś nie obejmuje. Kwoty na osobę zostają osobno („≈ 86 zł / os.”).
 */
function plnOf(
  amounts: Amount[],
  date: string | undefined,
  rate: RateLookup,
): Amount[] | undefined {
  if (!amounts.some((a) => a.currency !== 'PLN')) return undefined
  const day = rateDate(date)
  const converted: Amount[] = []
  for (const a of amounts) {
    const r = a.currency === 'PLN' ? 1 : rate(a.currency, day)
    if (r === undefined) return undefined
    converted.push({
      value: a.value * r,
      currency: 'PLN',
      ...(a.max !== undefined && { max: a.max * r }),
      ...(a.perPerson && { perPerson: true as const }),
    })
  }
  return sumByCurrency(converted)
}

/**
 * Plakietka z sumą kwot karty (per waluta). Kwota w obcej walucie pokazuje się na przemian w niej
 * i w złotych — wszystkie kwoty w aplikacji obracają się tym samym zegarem, a oba napisy stoją
 * w jednej komórce siatki, żeby wiersz karty nie skakał przy zmianie.
 */
export function AmountBadge({
  amounts,
  date,
  className,
  plain,
}: {
  amounts: Amount[]
  /** Data karty — po jej kursie przeliczamy na złote (bez daty: kurs z dzisiaj). */
  date?: string
  className?: string
  /** Sama kwota bez tła (Lista): nie konkuruje z tytułem karty. */
  plain?: boolean
}) {
  const today = todayLocal()
  const pairs = useMemo(
    () => amounts.map((a) => ({ currency: a.currency, date: rateDate(date, today) })),
    [amounts, date, today],
  )
  const rate = useRates(pairs)
  const showPln = useCurrencyFlip()
  if (!amounts.length) return null
  const sums = sumByCurrency(amounts)
  const text = sums.map(formatAmount).join(' + ')
  const pln = plnOf(sums, date, rate)
  const style = cx(
    // Kwota bez koloru (pomarańcz to typ „jedzenie”): pogrubione cyfry o stałej szerokości.
    'shrink-0 text-2xs font-bold text-text tabular-nums',
    !plain && 'rounded-small bg-raised px-1.5 py-0.5',
    className,
  )
  if (!pln) return <span className={style}>{text}</span>
  const plnText = `≈ ${pln.map(formatAmount).join(' + ')}`
  return (
    <span className={cx('flip', style)} title={`${text} · ${plnText}`}>
      <span aria-hidden={showPln}>{text}</span>
      <span aria-hidden={!showPln}>{plnText}</span>
    </span>
  )
}

/** Liczba dochodzi do nowej wartości w ~300 ms zamiast przeskakiwać. */
function useAnimatedNumber(target: number): number {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    const start = from.current
    if (start === target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      from.current = target
      setShown(target)
      return
    }
    const began = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - began) / 300)
      const value = start + (target - start) * (1 - (1 - p) ** 3)
      from.current = value
      setShown(p === 1 ? target : Math.round(value * 100) / 100)
      if (p < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [target])
  return shown
}

/** Sumy kart w PLN i walucie głównej wyjazdu, po kursach NBP z dat kart; na osobę × podróżni. */
export function useTotals(cards: CardSnapshot[], mainCurrency: string, travelers: number) {
  const today = todayLocal()
  const pairs = useMemo(
    () => [
      ...cards.flatMap((c) =>
        (c.amounts ?? []).map((a) => ({ currency: a.currency, date: rateDate(c.date, today) })),
      ),
      { currency: mainCurrency, date: today },
    ],
    [cards, mainCurrency, today],
  )
  const rate = useRates(pairs)
  return useMemo(
    () => totals(cards, rate, today, mainCurrency, travelers),
    [cards, rate, today, mainCurrency, travelers],
  )
}

/**
 * „1 230 zł · ≈ 285 €” — zero kwot = nic. Przy więcej niż jednej osobie suma przechodzi na przemian
 * w kwotę na osobę („615 zł / os.”) tym samym zegarem, co waluty kart (`.flip`: jedna komórka
 * siatki, więc wiersz nie skacze).
 */
export function TotalsText({
  cards,
  mainCurrency,
  travelers,
  className,
}: {
  cards: CardSnapshot[]
  mainCurrency: string
  /** Podróżni wyjazdu; przy więcej niż jednej osobie suma przeplata się z kwotą na osobę. */
  travelers: number
  className?: string
}) {
  const t = useTotals(cards, mainCurrency, travelers)
  const pln = useAnimatedNumber(t.pln)
  const main = useAnimatedNumber(t.main?.value ?? 0)
  const showPerPerson = useCurrencyFlip()
  const any = cards.some((c) => !c.deletedAt && c.amounts?.length)
  if (!any) return null
  // Widełki pokazujemy bez animacji: dwie granice dochodzące osobno tylko rozpraszają.
  const range = t.plnMax !== undefined
  const total =
    t.pln > 0 &&
    formatAmount({
      value: range ? t.pln : pln,
      currency: 'PLN',
      ...(range && { max: t.plnMax }),
    })
  const each =
    total && travelers > 1 && formatAmount({ ...perPersonOf(t, travelers), perPerson: true })
  const rest = [
    t.main && t.main.value > 0 && `≈ ${formatAmount(range ? t.main : { ...t.main, value: main })}`,
    ...t.unconverted.map((a) => `+ ${formatAmount(a)} (bez kursu)`),
  ].filter(Boolean)
  return (
    <span className={cx('font-bold tabular-nums', className)}>
      {each ? (
        <span className="flip justify-items-end" title={`${total} · ${each}`}>
          <span aria-hidden={showPerPerson}>{total}</span>
          <span aria-hidden={!showPerPerson}>{each}</span>
        </span>
      ) : (
        total
      )}
      {rest.length > 0 && `${total ? ' · ' : ''}${rest.join(' · ')}`}
    </span>
  )
}

/**
 * Suma dnia w nagłówku: w walucie bazowej wyjazdu, z (i). Najechanie myszą albo dotknięcie pokazuje
 * złotówki (dotknięcie przełącza na stałe, do następnego). Wyjazd w PLN: sama kwota, bez (i).
 */
export function DayTotal({
  cards,
  mainCurrency,
  travelers,
}: {
  cards: CardSnapshot[]
  mainCurrency: string
  travelers: number
}) {
  const t = useTotals(cards, mainCurrency, travelers)
  const [pinned, setPinned] = useState(false)
  const [hover, setHover] = useState(false)
  if (!t.pln && !t.unconverted.length) return null
  const plnText = formatAmount({
    value: t.pln,
    currency: 'PLN',
    ...(t.plnMax !== undefined && { max: t.plnMax }),
  })
  const extra = t.unconverted.map((a) => ` + ${formatAmount(a)}`).join('')
  if (!t.main)
    return (
      <span className="shrink-0 text-xs font-bold tabular-nums">
        {plnText}
        {extra}
      </span>
    )
  const showPln = pinned || hover
  return (
    <button
      type="button"
      onClick={() => setPinned((v) => !v)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(false)}
      aria-pressed={showPln}
      aria-label={`wydatki dnia: ${formatAmount(t.main)}, w złotych ${plnText}`}
      title={showPln ? `w ${t.main.currency}: ${formatAmount(t.main)}` : `w złotych: ${plnText}`}
      className="hit flex shrink-0 items-center gap-1 text-xs font-bold tabular-nums hover:text-accent"
    >
      {showPln ? plnText : formatAmount(t.main)}
      {extra}
      <Info className="size-3.5 text-subtle" aria-hidden="true" />
    </button>
  )
}
