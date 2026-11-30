import * as Y from 'yjs'

// Mapy dokumentu wyjazdu (cards, frames, edges, widgets, attachments, packing) trzymają Y.Map na
// każdy element, ale dokument przychodzi od klientów: zwykły obiekt albo napis pod kluczem wywracał
// odczyt (`card.entries`, `f.toJSON`, `m.get` to nie funkcje) — i cały wyjazd przestawał się otwierać.

/** Wpisy mapy, których wartość jest Y.Map; resztę pomijamy. */
export function yMapEntries<V = unknown>(map: Y.Map<Y.Map<V>>): [string, Y.Map<V>][] {
  return [...map.entries()].filter((e): e is [string, Y.Map<V>] => e[1] instanceof Y.Map)
}

/** Wartości mapy, które są Y.Map. */
export const yMapValues = <V = unknown>(map: Y.Map<Y.Map<V>>): Y.Map<V>[] =>
  yMapEntries(map).map(([, v]) => v)
