import { describe, expect, it } from 'vitest'
import { clipPayload, isPushEndpoint, pushTopic } from './push-endpoint'

describe('isPushEndpoint', () => {
  it.each([
    ['https://fcm.googleapis.com/fcm/send/abc', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/abc', true],
    ['https://web.push.apple.com/abc', true],
    ['https://wns2-par02p.notify.windows.com/w/?token=abc', true],
    ['http://fcm.googleapis.com/fcm/send/abc', false],
    ['https://fcm.googleapis.com:8443/fcm/send/abc', false],
    ['https://fcm.googleapis.com.evil.com/x', false],
    ['http://postgres:5432/x', false],
    ['https://127.0.0.1/x', false],
    ['nie adres', false],
  ])('%s → %s', (url, ok) => expect(isPushEndpoint(url)).toBe(ok))
})

describe('pushTopic (BUGS.md #22)', () => {
  it('tag „czasu wyjść” z „>” daje temat, który web-push przyjmuje', async () => {
    const webpush = (await import('web-push')).default
    const keys = webpush.generateVAPIDKeys()
    webpush.setVapidDetails('mailto:test@example.com', keys.publicKey, keys.privateKey)
    const sub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/x',
      keys: {
        p256dh:
          'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
    }
    for (const tag of [
      'leave-start>abc123',
      'leave-abc>def',
      'changes-0e9c7c8e-1a2b-4c3d-8e9f-0123456789ab',
    ]) {
      const topic = pushTopic(tag)
      expect(topic?.length).toBeLessThanOrEqual(32)
      expect(() => webpush.generateRequestDetails(sub, 'x', { topic })).not.toThrow()
    }
    expect(pushTopic(undefined)).toBeUndefined()
  })
})

describe('clipPayload (BUGS.md #23)', () => {
  it('bardzo długi tytuł i treść mieszczą się w limicie usług push', () => {
    const payload = clipPayload({
      title: 'Zażółć gęślą jaźń '.repeat(500),
      body: 'ąęśćżźńół '.repeat(1000),
      url: '/trips/0e9c7c8e-1a2b-4c3d-8e9f-0123456789ab/list?card=abcdefghijkl',
      tag: 'card-abcdefghijkl',
    })
    expect(new TextEncoder().encode(JSON.stringify(payload)).length).toBeLessThan(3000)
    expect(payload.title.endsWith('…')).toBe(true)
    expect(clipPayload({ title: 'krótki', body: 'ok' })).toEqual({ title: 'krótki', body: 'ok' })
  })
})
