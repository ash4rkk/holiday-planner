// Udostępnienia w IndexedDB, wspólne dla service workera i strony (bez Reacta i Next):
//   pending   — dane z „Udostępnij → Planer”, czekają na wybór wyjazdu,
//   outbox    — wybrane, czekają na wysłanie (offline: do powrotu sieci),
//   imports   — pliki do odczytania przez AI,
//   questions — pytania do czatu zadane bez zasięgu.

import type { CardType } from '@planer/core'

export type PendingShare = {
  id: string
  title?: string
  text?: string
  url?: string
  files: File[]
  createdAt: number
}

export type OutboxShare = {
  clientKey: string
  tripId: string
  title?: string
  text?: string
  url?: string
  note?: string
  /** Typ karty wybrany w arkuszu. */
  type?: CardType
  /** Miejsce rozwinięte na ekranie udostępniania (bez sieci go nie ma — rozwinie serwer). */
  place?: { name: string; address?: string; lat?: number; lng?: number; mapsUrl?: string }
  createdAt: number
}

/** Pytanie do czatu zadane bez zasięgu — poleci, gdy sieć wróci. */
export type ChatQuestion = {
  id: string
  tripId: string
  text: string
  createdAt: number
}

/** Plik do importu AI (zdjęcie, PDF) — czeka na sieć, potem upload → szkic karty. */
export type ImportJob = {
  id: string
  tripId: string
  file: File
  createdAt: number
  /** Załącznik już wysłany: ponowienie nie wysyła pliku drugi raz. */
  attachment?: Record<string, unknown> & { id: string }
  /** Ile razy serwer nie odczytał pliku; po kilku próbach zadanie odpada. */
  attempts?: number
  /** „Przez API” przy imporcie czekającym na lokalnego Claude: jednorazowo drogą API. */
  viaApi?: boolean
}

type Stores = {
  pending: PendingShare
  outbox: OutboxShare
  imports: ImportJob
  questions: ChatQuestion
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('planer-share', 3)
    req.onupgradeneeded = (event) => {
      const db = req.result
      if (event.oldVersion < 1) {
        db.createObjectStore('pending', { keyPath: 'id' })
        db.createObjectStore('outbox', { keyPath: 'clientKey' })
      }
      if (event.oldVersion < 2) db.createObjectStore('imports', { keyPath: 'id' })
      if (event.oldVersion < 3) db.createObjectStore('questions', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(
  store: keyof Stores,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(store, mode).objectStore(store))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export const shareStore = {
  put: <K extends keyof Stores>(store: K, value: Stores[K]) =>
    run(store, 'readwrite', (s) => s.put(value)),
  all: <K extends keyof Stores>(store: K) =>
    run(store, 'readonly', (s) => s.getAll() as IDBRequest<Stores[K][]>),
  delete: (store: keyof Stores, key: string) => run(store, 'readwrite', (s) => s.delete(key)),
}

export function randomId(): string {
  return crypto.randomUUID()
}
