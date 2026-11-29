import { type IncomingMessage, STATUS_CODES } from 'node:http'
import type { Duplex } from 'node:stream'
import { AccessDenied, authenticate } from './auth'

/** Odpowiada na żądanie upgrade i zamyka tylko to połączenie. */
function refuse(socket: Duplex, status: number) {
  // Samo end() nie wystarczy: serwer HTTP ma allowHalfOpen, a tego socketu nikt już nie czyta,
  // więc klient, który nie zamknie swojej strony, trzymałby deskryptor bez końca.
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
    () => socket.destroy(),
  )
}

/**
 * Hook onUpgrade: bez ważnego JWT nie ma nawet połączenia WebSocket. Hocuspocus nie łapie błędów
 * z tego hooka (nieobsłużona obietnica kończy proces i traci dokumenty czekające na zapis), więc
 * odmowę wysyłamy sami, a `throw null` tylko przerywa dalszą obsługę żądania.
 */
export async function guardUpgrade({
  request,
  socket,
}: {
  request: IncomingMessage
  socket: Duplex
}) {
  // Przed zdarzeniem upgrade serwer HTTP zdejmuje swój nasłuch `error`; bez tego klient rozłączony
  // w trakcie sprawdzania tokenu to nieobsłużone zdarzenie, czyli też koniec procesu.
  socket.on('error', () => {})

  const headers = new Headers()
  for (const [key, value] of Object.entries(request.headers)) {
    if (typeof value === 'string') headers.set(key, value)
  }

  try {
    await authenticate(headers)
  } catch (error) {
    if (error instanceof AccessDenied) {
      console.warn('[sync] upgrade:', error.message)
      refuse(socket, error.status)
    } else {
      console.error('[sync] upgrade:', error)
      refuse(socket, 500)
    }
    throw null
  }
}
