import { type CardSnapshot, openingProblem, openingSummary } from '@planer/core'
import { Clock3 } from 'lucide-react'
import { cx } from '@/components/ui'

/**
 * Etykieta, gdy godzina karty nie gra z godzinami otwarcia („zamknięte w poniedziałek”, „zamykają
 * o 18:00”). Godziny sprawdza raz AI, a etykieta liczy się sama przy każdym przeniesieniu karty.
 * Bursztyn jak przy „do rezerwacji”: jest co zrobić, ale nic się jeszcze nie stało.
 */
export function OpeningMark({ card, className }: { card: CardSnapshot; className?: string }) {
  const problem = openingProblem(card)
  if (!problem) return null
  return (
    <span
      title={card.opening ? openingSummary(card.opening) : problem.label}
      className={cx(
        'flex shrink-0 items-center gap-1 self-center rounded-small bg-amber/15 px-1.5 py-0.5 text-2xs font-bold text-amber',
        className,
      )}
    >
      <Clock3 className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
      {problem.label}
    </span>
  )
}
