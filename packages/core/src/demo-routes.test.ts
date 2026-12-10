import { describe, expect, it } from 'vitest'
import { demoTransit } from './demo-routes'

const walk = { minutes: 40, km: 3.2 }

describe('demoTransit', () => {
  it('przy arriveBy bierze ostatni kurs, z którym się zdąży', () => {
    const plan = demoTransit(walk, { arriveBy: '10:00' })
    const ride = plan.steps.find((s) => s.kind === 'transit')
    // 16 min jazdy + 5 min dojścia: najpóźniej 09:39, kursy co 10 min → 09:30
    expect(ride?.departs).toBe('09:30')
    expect(plan.departAt).toBe('09:24')
    expect(plan.minutes).toBe(6 + 16 + 5)
  })

  it('przy leaveAt bierze pierwszy kurs po dojściu na przystanek', () => {
    const plan = demoTransit(walk, { leaveAt: '17:55' })
    expect(plan.steps.find((s) => s.kind === 'transit')?.departs).toBe('18:10')
  })

  it('jest szybszy niż pieszo, więc choosePlan go wybierze', () => {
    expect(demoTransit(walk, { leaveAt: '12:00' }).minutes).toBeLessThan(walk.minutes)
  })

  it('ten sam odcinek daje tę samą linię', () => {
    const route = (p: ReturnType<typeof demoTransit>) => {
      const { line, vehicle, from, to } = p.steps[1] ?? {}
      return { line, vehicle, from, to }
    }
    expect(route(demoTransit(walk, { leaveAt: '08:00' }))).toEqual(
      route(demoTransit(walk, { arriveBy: '20:00' })),
    )
  })
})
