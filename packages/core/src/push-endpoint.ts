// Serwer wysyła POST pod endpoint subskrypcji, więc wolno tylko do usług push przeglądarek
// (bez tego zalogowana sesja mogłaby skierować serwer pod adres wewnętrzny).
const PUSH_HOST =
  /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/i

export function isPushEndpoint(raw: string): boolean {
  try {
    const url = new URL(raw)
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      PUSH_HOST.test(url.hostname)
    )
  } catch {
    return false
  }
}

/**
 * Nagłówek Topic (zastępowanie starszego powiadomienia tym samym tematem): tylko znaki URL-safe
 * base64, najwyżej 32. Tag „czas wyjść” ma w sobie id odcinka z „>” (`leave-start>abc`) —
 * web-push odrzucał go przed wysłaniem, więc te powiadomienia nigdy nie dochodziły.
 */
export function pushTopic(tag: string | undefined): string | undefined {
  const topic = tag?.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 32)
  return topic || undefined
}

/** Najdłuższy tytuł i treść powiadomienia (znaki); polskie litery to 2 bajty w UTF-8. */
const MAX_TITLE = 120
const MAX_BODY = 600

/**
 * Treść powiadomienia w limicie usług push (ok. 4 KB po zaszyfrowaniu, FCM: 4096 B). Tytuł karty
 * to pierwsza linia jej treści — bez limitu — więc za długie powiadomienie usługa odrzucała (413),
 * a worker ponawiał je co 30 s przez dwie godziny.
 */
export function clipPayload<T extends { title: string; body: string }>(payload: T): T {
  const clip = (text: string, max: number) =>
    text.length > max ? `${text.slice(0, max - 1)}…` : text
  return { ...payload, title: clip(payload.title, MAX_TITLE), body: clip(payload.body, MAX_BODY) }
}
