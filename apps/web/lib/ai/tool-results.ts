import { type Rejection, rejectionsNote } from '@planer/core'

// Wyniki narzędzi z propozycjami — to, co wraca do modelu po `propose_*`. Sama liczba nie
// wystarczała: model nie wiedział, że pola odpadły, i opisywał w tekście zmiany, których nie było.
// Odrzucenia dostaje tylko model; osoba widzi same propozycje.

const withRejections = (text: string, noun: string, rejected: Rejection[]) =>
  [text, rejectionsNote(noun, rejected)].filter(Boolean).join('\n\n')

export const cardsResult = (count: number, rejected: Rejection[]) =>
  withRejections(
    `Pokazano propozycji: ${count}. Czekają na zatwierdzenie osoby — jeszcze ich nie ma w planie.`,
    'karta',
    rejected,
  )

export const changesResult = (count: number, rejected: Rejection[]) =>
  withRejections(
    `Pokazano zmian: ${count}. Czekają na zatwierdzenie osoby — plan jeszcze się nie zmienił.`,
    'zmiana',
    rejected,
  )

export const placeChecksResult = (count: number, rejected: Rejection[]) =>
  withRejections(
    `Pokazano sprawdzonych miejsc: ${count}. Czekają na zatwierdzenie osoby.`,
    'miejsce',
    rejected,
  )
