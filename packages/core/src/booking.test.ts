import { describe, expect, it } from 'vitest'
import { bookingStale, bookingTodo, parseBooking } from './booking'

const now = new Date('2026-11-30T12:00:00Z')

describe('parseBooking', () => {
  it('bierze link, termin i uwagę', () => {
    const b = parseBooking(
      {
        needs_booking: true,
        tickets_url: 'https://jegy.parlament.hu',
        booking_by: '2026-12-20',
        booking_note: 'bilet na konkretną godzinę, taniej dla obywateli UE',
      },
      now,
    )
    expect(b).toEqual({
      required: true,
      // safeUrl normalizuje adres (jak w propozycjach kart).
      url: 'https://jegy.parlament.hu/',
      by: '2026-12-20',
      note: 'bilet na konkretną godzinę, taniej dla obywateli UE',
      checkedAt: '2026-11-30T12:00:00.000Z',
    })
  })

  it('„nie trzeba biletu” to pełna odpowiedź', () => {
    expect(parseBooking({ needs_booking: false }, now)).toEqual({
      required: false,
      checkedAt: '2026-11-30T12:00:00.000Z',
    })
  })

  it('bez odpowiedzi modelu nie ma rezerwacji; złe pola odpadają', () => {
    expect(parseBooking({ tickets_url: 'https://x.pl' }, now)).toBeUndefined()
    expect(parseBooking(null, now)).toBeUndefined()
    const b = parseBooking(
      { needs_booking: true, tickets_url: 'javascript:alert(1)', booking_by: 'wkrótce' },
      now,
    )
    expect(b).toEqual({ required: true, checkedAt: '2026-11-30T12:00:00.000Z' })
  })
})

describe('bookingTodo', () => {
  const booking = (extra: Record<string, unknown> = {}) =>
    parseBooking({ needs_booking: true, ...extra }, now) as never

  it('bez terminu mówi „do rezerwacji”', () => {
    expect(bookingTodo({ booking: booking() }, '2026-11-30')).toEqual({
      label: 'do rezerwacji',
      late: false,
    })
  })

  it('z terminem pokazuje datę i wie, że minął', () => {
    const b = booking({ booking_by: '2026-12-20' })
    expect(bookingTodo({ booking: b }, '2026-11-30')?.label).toBe('bilety do 20 gru')
    expect(bookingTodo({ booking: b }, '2026-11-30')?.late).toBe(false)
    expect(bookingTodo({ booking: b }, '2026-12-21')?.late).toBe(true)
  })

  it('nic do zrobienia: zarezerwowane, bilet niepotrzebny, karta w koszu albo pominięta', () => {
    expect(bookingTodo({ booking: booking(), status: 'booked' }, '2026-11-30')).toBeUndefined()
    expect(
      bookingTodo({ booking: parseBooking({ needs_booking: false }, now) as never }, '2026-11-30'),
    ).toBeUndefined()
    expect(bookingTodo({ booking: booking(), deletedAt: 'x' }, '2026-11-30')).toBeUndefined()
    expect(bookingTodo({ booking: booking(), skipped: true }, '2026-11-30')).toBeUndefined()
    expect(bookingTodo({}, '2026-11-30')).toBeUndefined()
  })
})

describe('bookingStale', () => {
  it('po pół roku warto sprawdzić ponownie', () => {
    const b = parseBooking({ needs_booking: true }, new Date('2026-01-10T12:00:00Z')) as never
    expect(bookingStale(b, now)).toBe(true)
    expect(bookingStale(parseBooking({ needs_booking: true }, now) as never, now)).toBe(false)
  })
})
