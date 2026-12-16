// Krótki dziennik w terminalu: jakie zadania przyszły i jak się skończyły.

const KIND: Record<string, string> = { chat: 'czat', import: 'import', place: 'nazwa miejsca' }

const time = () => new Date().toLocaleTimeString('pl-PL', { hour12: false })

export const log = {
  info: (text: string) => console.log(`${time()}  ${text}`),
  warn: (text: string) => console.warn(`${time()}  ● ${text}`),
  kind: (kind: string) => KIND[kind] ?? kind,
}
