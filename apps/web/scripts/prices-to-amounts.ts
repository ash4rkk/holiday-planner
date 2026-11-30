import { HocuspocusProvider } from '@hocuspocus/provider'
import {
  amountSyntax,
  cardsOf,
  contentOf,
  formatAmount,
  priceInText,
  readCards,
} from '@planer/core'
import * as Y from 'yjs'

// Jednorazowe przerobienie kart: ceny opisane słowami („bilet ok. 3 000–4 000 HUF (przybl.)”)
// stają się kwotą karty w składni `/+`, więc wchodzą do sum dnia i wyjazdu. Zmieniamy tylko karty,
// które kwoty jeszcze nie mają, i tylko pierwszą cenę w karcie (zwykle wejście, nie dodatek).
// Idzie przez serwer sync, czyli tą samą drogą co telefon — oba urządzenia zobaczą zmianę.
//
//   pnpm --filter @planer/web prices:fix <tripId>            # tylko pokaż, nic nie zmieniaj
//   pnpm --filter @planer/web prices:fix <tripId> --apply    # zapisz

const [tripId, ...flags] = process.argv.slice(2)
const apply = flags.includes('--apply')
const url = process.env.NEXT_PUBLIC_SYNC_URL || 'ws://localhost:1234'

if (!tripId) {
  console.error('podaj identyfikator wyjazdu')
  process.exit(2)
}

const doc = new Y.Doc()
const provider = new HocuspocusProvider({ url, name: tripId, document: doc, token: 'dev' })
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`sync (${url}) nie odpowiedział`)), 15_000)
  provider.on('synced', () => {
    clearTimeout(timer)
    resolve()
  })
})

type Change = {
  title: string
  before: string
  after: string
  amount: string
  perPerson: boolean
  write: () => void
}

const changes: Change[] = []
const skipped: string[] = []
const map = cardsOf(doc)

for (const card of readCards(doc)) {
  if (card.deletedAt) continue
  if (card.amounts?.length) continue
  const content = contentOf(map.get(card.id) as Y.Map<unknown>)
  if (!(content instanceof Y.XmlFragment)) continue
  let found: Change | undefined
  // Pierwszy akapit to tytuł karty — ceny szukamy dalej.
  for (const paragraph of content.toArray().slice(1)) {
    if (found) break
    if (!(paragraph instanceof Y.XmlElement)) continue
    for (const node of paragraph.toArray()) {
      if (!(node instanceof Y.XmlText)) continue
      const text = node.toString()
      const price = priceInText(text)
      if (!price) continue
      const syntax = amountSyntax(price.amount)
      found = {
        title: card.title || 'bez tytułu',
        before: text.slice(price.start, price.end),
        after: syntax,
        amount: formatAmount(price.amount),
        perPerson: price.perPerson,
        write: () => {
          node.delete(price.start, price.end - price.start)
          node.insert(price.start, syntax)
        },
      }
      break
    }
  }
  if (found) changes.push(found)
  else skipped.push(card.title || 'bez tytułu')
}

console.log(`\n${apply ? 'przerabiam' : 'na próbno'} · wyjazd ${tripId}\n`)
for (const c of changes) {
  console.log(`- ${c.title}`)
  console.log(`    „${c.before}” → „${c.after}”  =  ${c.amount}${c.perPerson ? ' na osobę' : ''}`)
}
console.log(`\nkart do zmiany: ${changes.length}, bez ceny w treści: ${skipped.length}`)
const perPerson = changes.filter((c) => c.perPerson).length
if (perPerson)
  console.log(
    `z tego ceny na osobę: ${perPerson} (kwota zostaje taka jak w tekście, za jedną osobę)`,
  )

if (apply) {
  doc.transact(() => {
    for (const c of changes) c.write()
  })
  // Chwila na zapis po stronie serwera (zapisuje z debounce).
  await new Promise((r) => setTimeout(r, 4000))
  const withAmount = readCards(doc).filter((c) => !c.deletedAt && c.amounts?.length).length
  console.log(`zapisane · kart z kwotą w wyjeździe: ${withAmount}`)
}

provider.destroy()
process.exit(0)
