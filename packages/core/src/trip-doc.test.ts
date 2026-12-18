import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { totals } from './amounts'
import { type CardSnapshot, isIdea } from './cards'
import { computeReminders } from './reminders'
import {
  cardsOf,
  contentOf,
  createCard,
  fragmentLines,
  groupCardsByDay,
  moveCardToDay,
  moveToIdeas,
  outsideTrip,
  purgeTrash,
  readCards,
  restoreCard,
  trashCard,
  undoable,
  updateCard,
} from './trip-doc'

function setText(doc: Y.Doc, id: string, blocks: [string, string][]) {
  const fragment = contentOf(cardsOf(doc).get(id) as Y.Map<unknown>)
  doc.transact(() => {
    for (const [name, text] of blocks) {
      const el = new Y.XmlElement(name)
      const t = new Y.XmlText()
      t.insert(0, text)
      el.insert(0, [t])
      fragment.push([el])
    }
  })
}

describe('trip doc', () => {
  it('tworzy kartę z domyślnymi polami i pustą treścią', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'food', date: '2027-07-14' })
    const [card] = readCards(doc)
    expect(card).toMatchObject({ id, type: 'food', date: '2027-07-14', pinned: false, title: '' })
    expect(card?.attachmentIds).toEqual([])
  })

  it('tytuł i podgląd z treści', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight' })
    setText(doc, id, [
      ['heading', 'Koloseum'],
      ['paragraph', 'bilety online'],
      ['paragraph', ''],
      ['paragraph', 'wejście od via Sacra'],
    ])
    const [card] = readCards(doc)
    expect(card?.title).toBe('Koloseum')
    expect(card?.preview).toBe('bilety online · wejście od via Sacra')
  })

  it('linie z zagnieżdżonych list', () => {
    const doc = new Y.Doc()
    const fragment = doc.getXmlFragment('x')
    const list = new Y.XmlElement('taskList')
    const item = new Y.XmlElement('taskItem')
    const p = new Y.XmlElement('paragraph')
    const t = new Y.XmlText()
    t.insert(0, 'paszport')
    p.insert(0, [t])
    item.insert(0, [p])
    list.insert(0, [item])
    fragment.insert(0, [list])
    expect(fragmentLines(fragment)).toEqual(['paszport'])
  })

  it('zmienia i czyści pola', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'stay', date: '2027-07-14' })
    updateCard(doc, id, { endDate: '2027-07-16', time: '15:00' })
    updateCard(doc, id, { time: undefined })
    const [card] = readCards(doc)
    expect(card?.endDate).toBe('2027-07-16')
    expect(card?.time).toBeUndefined()
  })

  it('kosz: usuwa, przywraca i czyści po 30 dniach', () => {
    const doc = new Y.Doc()
    const a = createCard(doc, { type: 'note' })
    const b = createCard(doc, { type: 'note' })
    trashCard(doc, a, new Date('2027-01-01T00:00:00Z'))
    trashCard(doc, b, new Date('2027-01-25T00:00:00Z'))
    restoreCard(doc, b)
    trashCard(doc, b, new Date('2027-01-25T00:00:00Z'))
    expect(purgeTrash(doc, new Date('2027-02-05T00:00:00Z'))).toBe(1)
    expect(readCards(doc).map((c) => c.id)).toEqual([b])
  })
})

describe('groupCardsByDay', () => {
  it('przypięte, wszystkie dni wyjazdu, dni spoza zakresu, bez daty i kosz', () => {
    const doc = new Y.Doc()
    const t = (iso: string) => new Date(iso)
    createCard(doc, { type: 'sight', date: '2027-07-15', time: '18:00' }, t('2027-01-01T00:00:01Z'))
    createCard(doc, { type: 'food', date: '2027-07-15', time: '09:30' }, t('2027-01-01T00:00:02Z'))
    createCard(doc, { type: 'stay', date: '2027-07-15' }, t('2027-01-01T00:00:03Z'))
    createCard(doc, { type: 'transport', date: '2027-07-10' }, t('2027-01-01T00:00:04Z'))
    createCard(doc, { type: 'note', pinned: true }, t('2027-01-01T00:00:05Z'))
    createCard(doc, { type: 'note' }, t('2027-01-01T00:00:06Z'))
    const gone = createCard(doc, { type: 'note', date: '2027-07-14' })
    trashCard(doc, gone)

    const g = groupCardsByDay(readCards(doc), { startDate: '2027-07-14', endDate: '2027-07-16' })
    expect(g.pinned).toHaveLength(1)
    expect(g.days.map((d) => [d.date, d.dayIndex, d.cards.length])).toEqual([
      ['2027-07-10', undefined, 1],
      ['2027-07-14', 1, 0],
      ['2027-07-15', 2, 3],
      ['2027-07-16', 3, 0],
    ])
    expect(g.days[2]?.cards.map((c) => c.type)).toEqual(['stay', 'food', 'sight'])
    expect(g.ideas).toHaveLength(1)
    expect(g.drafts).toEqual([])
    expect(g.trash).toHaveLength(1)
  })

  it('szkic bez dnia osobno, karta z dawnej ramki to zwykły pomysł', () => {
    const doc = new Y.Doc()
    const draft = createCard(doc, { type: 'sight', aiDraft: true })
    const dated = createCard(doc, { type: 'sight', aiDraft: true, date: '2027-07-14' })
    const framed = createCard(doc, { type: 'food' })
    doc.getMap<Y.Map<unknown>>('cards').get(framed)?.set('frameId', 'stara-ramka')

    const g = groupCardsByDay(readCards(doc), { startDate: '2027-07-14', endDate: '2027-07-14' })
    expect(g.drafts.map((c) => c.id)).toEqual([draft])
    expect(g.ideas.map((c) => c.id)).toEqual([framed])
    expect(g.days[0]?.cards.map((c) => c.id)).toEqual([dated])
    expect(isIdea(readCards(doc).find((c) => c.id === framed) as CardSnapshot)).toBe(true)
  })
})

describe('outsideTrip', () => {
  const start = '2027-07-14'
  const end = '2027-07-16'

  it('dni wyjazdu, także pierwszy i ostatni, nie są poza wyjazdem', () => {
    expect(outsideTrip('2027-07-14', start, end)).toBe(false)
    expect(outsideTrip('2027-07-15', start, end)).toBe(false)
    expect(outsideTrip('2027-07-16', start, end)).toBe(false)
  })

  it('dzień przed i po wyjeździe jest poza wyjazdem', () => {
    expect(outsideTrip('2027-07-13', start, end)).toBe(true)
    expect(outsideTrip('2027-07-17', start, end)).toBe(true)
  })

  it('wyjazd bez dat: żaden dzień nie jest poza wyjazdem', () => {
    expect(outsideTrip('2027-07-14', null, null)).toBe(false)
    expect(outsideTrip('2027-07-14', undefined, '2027-07-16')).toBe(false)
  })

  it('sama data początku: wyjazd to jeden dzień', () => {
    expect(outsideTrip('2027-07-14', start, null)).toBe(false)
    expect(outsideTrip('2027-07-15', start, null)).toBe(true)
    expect(outsideTrip('2027-07-13', start)).toBe(true)
  })
})

describe('moveCardToDay', () => {
  it('zmienia dzień i zachowuje godzinę', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight', date: '2027-07-14', time: '10:00' })
    moveCardToDay(doc, id, '2027-07-16')
    expect(readCards(doc)[0]).toMatchObject({ date: '2027-07-16', time: '10:00' })
  })

  it('nocleg zachowuje liczbę nocy', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'stay', date: '2027-07-14', endDate: '2027-07-17' })
    moveCardToDay(doc, id, '2027-07-20')
    expect(readCards(doc)[0]).toMatchObject({ date: '2027-07-20', endDate: '2027-07-23' })
  })

  it('bez dnia karta traci obie daty', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'stay', date: '2027-07-14', endDate: '2027-07-17' })
    moveCardToDay(doc, id, undefined)
    expect(readCards(doc)[0]?.date).toBeUndefined()
    expect(readCards(doc)[0]?.endDate).toBeUndefined()
  })
})

describe('miejsce karty na Tablicy', () => {
  it('nowa karta z datą staje pod kartami swojego dnia', () => {
    const doc = new Y.Doc()
    createCard(doc, { type: 'sight', date: '2027-07-14', x: 500, y: 100 })
    createCard(doc, { type: 'note', x: 2000, y: 2000 })
    const id = createCard(doc, { type: 'food', date: '2027-07-14' })
    const card = readCards(doc).find((c) => c.id === id)
    expect(card?.x).toBe(500)
    expect(card?.y).toBeGreaterThan(100)
  })

  it('jawna pozycja wygrywa', () => {
    const doc = new Y.Doc()
    createCard(doc, { type: 'sight', date: '2027-07-14', x: 500, y: 100 })
    const id = createCard(doc, { type: 'food', date: '2027-07-14', x: 7, y: 9 })
    expect(readCards(doc).find((c) => c.id === id)).toMatchObject({ x: 7, y: 9 })
  })

  it('zmiana dnia przenosi kartę do kolumny nowego dnia', () => {
    const doc = new Y.Doc()
    createCard(doc, { type: 'sight', date: '2027-07-15', x: 800, y: 100 })
    const id = createCard(doc, { type: 'food', date: '2027-07-14', x: 100, y: 100 })
    moveCardToDay(doc, id, '2027-07-15')
    expect(readCards(doc).find((c) => c.id === id)?.x).toBe(800)
  })
})

describe('status karty', () => {
  it('stare „zaliczone” czyta się jako ogarnięte, brak statusu zostaje brakiem', () => {
    const doc = new Y.Doc()
    const old = createCard(doc, { type: 'sight' })
    cardsOf(doc).get(old)?.set('status', 'done')
    createCard(doc, { type: 'note' })
    const [a, b] = readCards(doc)
    expect(a?.status).toBe('booked')
    expect(b?.status).toBeUndefined()
  })
})

describe('do pomysłów i pomijanie', () => {
  it('moveToIdeas: bez dnia, bez przypięcia, ramki i pominięcia', () => {
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'sight', date: '2027-07-14', time: '10:00', pinned: true })
    updateCard(doc, id, { skipped: true })
    moveToIdeas(doc, id)
    const card = readCards(doc).find((c) => c.id === id)
    expect(card?.date).toBeUndefined()
    expect(card?.pinned).toBe(false)
    expect(card?.skipped).toBeUndefined()
    expect(card && isIdea(card)).toBe(true)
  })

  it('pominięta karta: bez przypomnień, dojazdów i w sumie', () => {
    const doc = new Y.Doc()
    const a = createCard(
      doc,
      { type: 'food', date: '2027-07-14', time: '12:00' },
      new Date(),
      'Obiad /+20€',
    )
    createCard(
      doc,
      { type: 'food', date: '2027-07-14', time: '19:00' },
      new Date(),
      'Kolacja /+30€',
    )
    updateCard(doc, a, { skipped: true })
    const cards = readCards(doc)
    expect(computeReminders(cards, 'x', 'Europe/Rome').map((r) => r.title)).toEqual([
      'Kolacja /+30€',
    ])
    expect(totals(cards, () => 4, '2027-07-14', 'EUR', 2).main?.value).toBe(30)
  })
})

describe('undoable', () => {
  it('cofa kosz i przeniesienie do pomysłów, nie ruszając cudzych zmian', () => {
    const doc = new Y.Doc()
    const a = createCard(doc, { type: 'note', date: '2027-07-14', time: '10:00' })
    const b = createCard(doc, { type: 'note', date: '2027-07-14' })
    const trash = undoable(doc, () => trashCard(doc, a))
    updateCard(doc, b, { time: '12:00' })
    trash.undo()
    expect(readCards(doc).find((c) => c.id === a)?.deletedAt).toBeUndefined()
    expect(readCards(doc).find((c) => c.id === b)?.time).toBe('12:00')

    const ideas = undoable(doc, () => moveToIdeas(doc, a))
    expect(readCards(doc).find((c) => c.id === a)?.date).toBeUndefined()
    ideas.undo()
    expect(readCards(doc).find((c) => c.id === a)?.date).toBe('2027-07-14')
    ideas.undo()
    expect(readCards(doc).find((c) => c.id === a)?.date).toBe('2027-07-14')
  })
})

describe('przypięte w dniu', () => {
  it('przypięta karta z dniem staje na górze kolumny i zostaje w swoim dniu na Liście', () => {
    const doc = new Y.Doc()
    const a = createCard(doc, { type: 'sight', date: '2027-07-14', time: '09:00' })
    const b = createCard(doc, { type: 'transport', date: '2027-07-14', time: '10:05' })
    const note = createCard(doc, { type: 'note', pinned: true })
    updateCard(doc, b, { pinned: true })
    const cards = readCards(doc)
    const y = (id: string) => cards.find((c) => c.id === id)?.y as number
    expect(y(b)).toBeLessThan(y(a))
    const g = groupCardsByDay(cards)
    expect(g.pinned.map((c) => c.id)).toEqual([note])
    // Na Liście dzień zostaje wg godziny; przypięte rysuje widok.
    expect(g.days[0]?.cards.map((c) => c.id)).toEqual([a, b])
  })
})

describe('pola z dokumentu bez typu (BUGS.md #15)', () => {
  it('karta i załącznik bez createdAt albo z liczbą w godzinie nie wywracają odczytu i sortowania', async () => {
    const { readAttachments } = await import('./attachments')
    const { exportModel } = await import('./export')
    const doc = new Y.Doc()
    const a = createCard(doc, { type: 'sight', date: '2027-07-14', time: '10:00' })
    createCard(doc, { type: 'sight', date: '2027-07-14', time: '10:00' })
    const map = doc.getMap<Y.Map<unknown>>('cards').get(a)
    map?.delete('createdAt')
    map?.set('time', 1000)
    const b = createCard(doc, { type: 'transport', date: '2027-07-14', time: '12:00' })
    doc.getMap<Y.Map<unknown>>('cards').get(b)?.set('endTime', 1300)
    doc.getMap<Y.Map<unknown>>('cards').get(b)?.set('location', { name: 7, lat: 'x' })
    doc.getMap<Y.Map<unknown>>('cards').get(b)?.set('content', 'zwykły napis')
    const att = new Y.Map<unknown>()
    doc.getMap<Y.Map<unknown>>('attachments').set('f1', att)
    att.set('cardId', a)
    doc.getMap<Y.Map<unknown>>('attachments').set('f2', new Y.Map<unknown>())
    expect(() => groupCardsByDay(readCards(doc))).not.toThrow()
    expect(() => readAttachments(doc)).not.toThrow()
    expect(() => exportModel(doc, { title: 'x', currencies: [], travelers: 2 })).not.toThrow()
    expect(readCards(doc).find((c) => c.id === a)?.time).toBeUndefined()
    const { spanMin, placeLine } = await import('./cards')
    const transport = readCards(doc).find((c) => c.id === b) as CardSnapshot
    expect(() => spanMin(transport)).not.toThrow()
    expect(placeLine(transport)).toBeUndefined()
    const c = createCard(doc, { type: 'sight', date: '2027-07-14', time: '15:00' })
    doc.getMap<Y.Map<unknown>>('cards').get(c)?.set('time', '25:99')
    const { dayLegs } = await import('./gaps')
    expect(readCards(doc).find((x) => x.id === c)?.time).toBeUndefined()
    for (const leg of dayLegs(readCards(doc), '2027-07-14'))
      expect(leg.leaveAt ?? '00:00').toMatch(/^\d{2}:\d{2}$/)
  })
})

describe('wartości spoza Y.Map w mapach dokumentu (BUGS.md #18)', () => {
  it('zwykły obiekt pod kluczem karty, strzałki, widżetu, pliku i pakowania nie wywraca odczytu', async () => {
    const { readEdges, readWidgets } = await import('./board')
    const { readAttachments } = await import('./attachments')
    const { readPacking } = await import('./packing')
    const { searchCards } = await import('./search')
    const { addVariant } = await import('./trip-doc')
    const doc = new Y.Doc()
    const ok = createCard(doc, { type: 'sight', date: '2027-07-14' }, new Date(), 'Zamek')
    const bad = { title: 'obiekt zamiast Y.Map' }
    doc.getMap('cards').set('zly', bad)
    doc.getMap('edges').set('zly', bad)
    doc.getMap('widgets').set('packing', bad)
    doc.getMap('attachments').set('zly', bad)
    doc.getMap('packing').set('zly', bad)
    doc.getMap<Y.Map<unknown>>('cards').get(ok)?.set('variantOf', 'zly')
    expect(readCards(doc).map((c) => c.id)).toEqual([ok])
    expect(readEdges(doc)).toEqual([])
    expect(readWidgets(doc)).toEqual([])
    expect(readAttachments(doc)).toEqual([])
    expect(readPacking(doc)).toEqual([])
    expect(searchCards(doc, 'zamek').map((h) => h.card.id)).toEqual([ok])
    const other = createCard(doc, { type: 'sight' }, new Date(), 'Inna')
    expect(() => addVariant(doc, other, ok)).not.toThrow()
  })
})

describe('pozycje spoza liczb (BUGS.md #19)', () => {
  it('jedna karta z y-napisem nie wpisuje NaN w pozycje całego dnia', () => {
    const doc = new Y.Doc()
    const a = createCard(doc, { type: 'sight', date: '2027-07-14', time: '12:00' })
    const b = createCard(doc, { type: 'sight', date: '2027-07-14', time: '09:00' })
    doc.getMap<Y.Map<unknown>>('cards').get(b)?.set('y', 'abc')
    createCard(doc, { type: 'sight', date: '2027-07-14', time: '10:00' })
    const y = doc.getMap<Y.Map<unknown>>('cards').get(a)?.get('y')
    expect(Number.isFinite(y)).toBe(true)
    for (const c of readCards(doc)) expect(Number.isFinite(c.y)).toBe(true)
  })
})

describe('przenoszenie i dopisywanie przy złych polach (BUGS.md #28)', () => {
  it('karta ze złym endDate przenosi się bez wyjątku, dopisek do karty bez treści nic nie robi', async () => {
    const { appendCardText, moveCardToDay } = await import('./trip-doc')
    const doc = new Y.Doc()
    const id = createCard(doc, { type: 'stay', date: '2027-07-14' })
    const map = doc.getMap<Y.Map<unknown>>('cards').get(id)
    map?.set('endDate', 'abc')
    expect(() => moveCardToDay(doc, id, '2027-07-16')).not.toThrow()
    expect(readCards(doc)[0]?.date).toBe('2027-07-16')
    map?.set('content', 'napis')
    expect(() => appendCardText(doc, id, 'bilety: https://x.pt')).not.toThrow()
  })
})

describe('createCard ze stałym id', () => {
  it('ta sama karta z dwóch urządzeń zostaje jedną kartą', () => {
    const a = new Y.Doc()
    const b = new Y.Doc()
    createCard(a, { type: 'sight' }, new Date(), 'Bastion', 'inbox-1')
    createCard(b, { type: 'sight' }, new Date(), 'Bastion', 'inbox-1')
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
    expect(readCards(a).filter((c) => c.id === 'inbox-1')).toHaveLength(1)
  })
})
