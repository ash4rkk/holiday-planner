import { describe, expect, it } from 'vitest'

// BUGS.md #20: zajęcie przypomnienia i podsumowania ma być atomowe (warunek w tym samym zapytaniu),
// inaczej dwa workery naraz wysyłają to samo. Bez bazy: sprawdzamy SQL, który pójdzie do Postgresa
// (postgres-js łączy się dopiero przy pierwszym zapytaniu).
process.env.DATABASE_URL ??= 'postgres://test@127.0.0.1:1/test'
const { claimReminderQuery } = await import('./reminders-db')
const { claimBriefingQuery } = await import('./settings')

describe('atomowe zajęcie wysyłki', () => {
  it('przypomnienie: UPDATE tylko niewysłanego i z returning', () => {
    const { sql } = claimReminderQuery({
      tripId: '00000000-0000-0000-0000-000000000000',
      cardId: 'k',
      fireAt: new Date('2027-07-14T08:00:00Z'),
    }).toSQL()
    expect(sql).toMatch(/"sent_at" is null/)
    expect(sql).toMatch(/returning/)
  })

  it('podsumowanie: upsert tylko, gdy zapisany dzień jest inny, z returning', () => {
    const { sql } = claimBriefingQuery('t', '2027-07-15').toSQL()
    expect(sql).toMatch(/on conflict .* do update .* where .* is distinct from to_jsonb/)
    expect(sql).toMatch(/returning/)
  })
})
