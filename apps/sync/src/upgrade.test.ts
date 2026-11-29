import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { PassThrough } from 'node:stream'
import { Server } from '@hocuspocus/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { guardUpgrade } from './upgrade'

// Prawdziwy serwer Hocuspocus: błąd z hooka onUpgrade wychodzi dopiero w jego obsłudze zdarzenia
// upgrade, więc sam hook wywołany w teście tego by nie pokazał.

let server: Server
let port: number

/** Wynik żądania upgrade: kod HTTP (101 = połączenie przyjęte) albo kod błędu sieci. */
function upgrade(headers: Record<string, string> = {}): Promise<number | string> {
  return new Promise((resolve) => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      path: '/sync',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...headers,
      },
    })
    request.on('response', (response) => {
      response.resume()
      resolve(response.statusCode ?? 0)
    })
    request.on('upgrade', (response, socket) => {
      socket.destroy()
      resolve(response.statusCode ?? 0)
    })
    request.on('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message))
    request.end()
  })
}

beforeAll(async () => {
  server = new Server({ quiet: true, stopOnSignals: false, onUpgrade: guardUpgrade })
  await new Promise<void>((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve))
  port = (server.httpServer.address() as AddressInfo).port
})

afterAll(async () => {
  await server.destroy()
})

beforeEach(() => {
  vi.stubEnv('APP_ORIGIN', 'https://planer.test')
  vi.stubEnv('CF_ACCESS_TEAM_DOMAIN', 'zespol.test')
  vi.stubEnv('CF_ACCESS_AUD', 'aud')
  vi.stubEnv('AUTH_DEV_EMAIL', '')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('odmowa przy upgrade', () => {
  it('bez tokenu daje 401, a serwer działa dalej', async () => {
    expect(await upgrade()).toBe(401)
    expect(await upgrade()).toBe(401)
  })

  it('zły token daje 401', async () => {
    expect(await upgrade({ 'Cf-Access-Jwt-Assertion': 'zly.token' })).toBe(401)
  })

  it('obcy Origin daje 403 także z tokenem', async () => {
    const headers = { Origin: 'https://obcy.test', 'Cf-Access-Jwt-Assertion': 'zly.token' }
    expect(await upgrade(headers)).toBe(403)
  })

  it('awaria sprawdzania daje 500, nie przepuszcza i nie kończy procesu', async () => {
    vi.stubEnv('CF_ACCESS_TEAM_DOMAIN', 'nie poprawna domena')
    expect(await upgrade({ 'Cf-Access-Jwt-Assertion': 'zly.token' })).toBe(500)
    vi.stubEnv('CF_ACCESS_TEAM_DOMAIN', 'zespol.test')
    expect(await upgrade()).toBe(401)
  })

  it('po odmowie przyjmuje poprawne połączenie', async () => {
    expect(await upgrade()).toBe(401)
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('AUTH_DEV_EMAIL', 'osoba@planer.test')
    expect(await upgrade()).toBe(101)
  })

  it('znosi klienta rozłączonego w trakcie sprawdzania', async () => {
    const socket = new PassThrough()
    const guarded = guardUpgrade({ request: { headers: {} } as http.IncomingMessage, socket })
    socket.destroy(new Error('read ECONNRESET'))
    await expect(guarded).rejects.toBeNull()
  })
})
