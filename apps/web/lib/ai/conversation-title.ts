const MAX = 80

/** Tytuł rozmowy z pierwszego pytania: jedna linia, najwyżej 80 znaków (jak w migracji 0021). */
export function conversationTitle(question: string): string {
  const line = question.replace(/\s+/g, ' ').trim()
  if (!line) return 'rozmowa'
  if (line.length <= MAX) return line
  const cut = line.slice(0, MAX)
  const space = cut.lastIndexOf(' ')
  return `${(space > MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`
}

/** Ile propozycji i zmian w odpowiedziach czeka jeszcze na decyzję osoby. */
export function undecided(
  rows: { proposals: unknown[]; changes: unknown[]; decisions: Record<string, unknown> }[],
): number {
  let open = 0
  for (const row of rows) {
    row.proposals.forEach((_, i) => {
      if (!row.decisions[`p${i}`]) open++
    })
    row.changes.forEach((_, i) => {
      if (!row.decisions[`c${i}`]) open++
    })
  }
  return open
}
