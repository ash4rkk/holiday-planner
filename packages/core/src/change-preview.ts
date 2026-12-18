import { amountSpans } from './amounts'
import { amountSyntax, type CardChange, lineWithAmount } from './proposals'

/** Linia podglądu: bez zmian, stara (przekreślona) albo nowa (zaznaczona). */
export type PreviewLine = { text: string; kind: 'same' | 'old' | 'new' }

/**
 * Treść karty `lines` (`cardLines`) ze zmianą treści naniesioną tak, jak zrobi to
 * `applyCardChange`: podmieniana linia zostaje przekreślona, nowa stoi zaraz pod nią.
 */
export function changePreview(lines: string[], change: CardChange): PreviewLine[] {
  const out: PreviewLine[] = lines.map((text) => ({ text, kind: 'same' }))
  /** Podmienia bieżącą (nieprzekreśloną) linię; pusty `next` = usunięcie. */
  const replace = (at: number, next: string) => {
    const line = out[at]
    if (!line) return
    const added: PreviewLine[] = next ? [{ text: next, kind: 'new' }] : []
    // Linia zmieniona już wcześniej w tej samej zmianie: przekreślony zostaje jej oryginał.
    if (line.kind === 'new') out.splice(at, 1, ...added)
    else out.splice(at, 1, { text: line.text, kind: 'old' }, ...added)
  }
  const current = () => out.filter((l) => l.kind !== 'old').map((l) => l.text)
  const indexOf = (text: string) =>
    out.findIndex((l) => l.kind !== 'old' && l.text.trim() === text.trim())
  if (change.replaceAmount) {
    const hit = lineWithAmount(current(), change.replaceAmount.old, change.replaceAmount.new)
    if (hit) replace(indexOf(hit.line), hit.next)
  }
  if (change.title) {
    // Tytuł = pierwsza linia; jej kwoty zostają doklejone na końcu (jak w `applyCardChange`).
    const first = current()[0]
    if (first === undefined) out.push({ text: change.title, kind: 'new' })
    else {
      const kept = amountSpans(first).map((s) => first.slice(s.start, s.end))
      replace(indexOf(first), [change.title, ...kept].join(' '))
    }
  }
  for (const { old, new: next } of change.replaceLines ?? []) replace(indexOf(old), next)
  const appended = [change.appendText, change.amount && amountSyntax(change.amount)]
    .filter(Boolean)
    .join('\n')
  for (const text of appended.split('\n')) if (text.trim()) out.push({ text, kind: 'new' })
  return out
}
