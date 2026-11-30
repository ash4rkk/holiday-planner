import { beforeEach, describe, expect, it } from 'vitest'
import { readPosition, savePosition, scrollKey, viewportKey } from './view-position'

// Node 26 daje localStorage tylko z --localstorage-file, więc w testach podstawiamy własny.
const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  })
})

const viewport = { x: 120, y: -40, zoom: 1.4 }

describe('położenie widoku', () => {
  it('wraca to, co zapisane tego samego dnia', () => {
    savePosition(viewportKey('t1'), viewport, '2026-11-30')
    expect(readPosition(viewportKey('t1'), { sameDay: true }, '2026-11-30')).toEqual(viewport)
  })

  it('zapis z innego dnia nie wraca, gdy pytamy o dzisiejszy', () => {
    savePosition(viewportKey('t1'), viewport, '2026-11-29')
    expect(readPosition(viewportKey('t1'), { sameDay: true }, '2026-11-30')).toBeUndefined()
    // Przewinięcie strony nie pyta o dzień — wraca zawsze.
    expect(readPosition(viewportKey('t1'), {}, '2026-11-30')).toEqual(viewport)
  })

  it('starszy format bez dnia czytamy jak zapis z dzisiaj', () => {
    store.set(viewportKey('t2'), JSON.stringify(viewport))
    expect(readPosition(viewportKey('t2'), { sameDay: true }, '2026-11-30')).toEqual(viewport)
  })

  it('brak wpisu i śmieci w zapisie dają undefined', () => {
    expect(readPosition(viewportKey('nic'), { sameDay: true })).toBeUndefined()
    store.set(scrollKey('t3', 'list'), '{to nie json')
    expect(readPosition(scrollKey('t3', 'list'))).toBeUndefined()
  })

  it('klucze rozdzielają wyjazdy i widoki', () => {
    savePosition(scrollKey('t1', 'list'), 320, '2026-11-30')
    savePosition(scrollKey('t1', 'today'), 90, '2026-11-30')
    expect(readPosition(scrollKey('t1', 'list'), {}, '2026-11-30')).toBe(320)
    expect(readPosition(scrollKey('t1', 'today'), {}, '2026-11-30')).toBe(90)
    expect(readPosition(scrollKey('t2', 'list'), {}, '2026-11-30')).toBeUndefined()
  })
})
