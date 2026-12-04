// Feature: web, Property 18: Unanswered-question and announcement ids are never shown or notified twice
// **Validates: Requirements 6.1, 6.2, 6.6, 6.7, 6.9**
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { mergeAnnouncements, type AnnouncementFeedState } from '../../../src/lib/model/announcements.ts'
import type { Announcement } from '../../../src/lib/api/contractTypes.ts'

// A small id pool makes repeats across and within responses likely.
const announcement: fc.Arbitrary<Announcement> = fc.record({
  id: fc.integer({ min: 0, max: 8 }).map((n) => `a_${n}`),
  kind: fc.constantFrom('reminder' as const, 'notice' as const),
  template: fc.constant('t'),
  text: fc.string(),
  locale: fc.constantFrom('id' as const, 'en' as const),
  sent_at: fc
    .integer({ min: Date.parse('2026-01-01T00:00:00Z'), max: Date.parse('2026-12-31T00:00:00Z') })
    .map((ms) => new Date(ms).toISOString()),
})

const responses = fc.array(fc.array(announcement, { maxLength: 6 }), { minLength: 1, maxLength: 8 })

describe('Property 18: announcement ids are never shown or notified twice', () => {
  it('shows each id once, notifies each id at most once, never on the first load, and tracks since', () => {
    fc.assert(
      fc.property(responses, (sequence) => {
        let state: AnnouncementFeedState | null = null
        const notified: string[] = []
        const everShown: Announcement[] = []

        sequence.forEach((incoming, index) => {
          const result = mergeAnnouncements(state, incoming)
          if (index === 0) expect(result.notify).toEqual([])
          notified.push(...result.notify.map((a) => a.id))
          everShown.push(...result.added)
          state = result.state

          const ids = state.items.map((a) => a.id)
          expect(new Set(ids).size).toBe(ids.length)
          // Every id seen so far is still shown.
          const seenIds = new Set(sequence.slice(0, index + 1).flat().map((a) => a.id))
          expect(new Set(ids)).toEqual(seenIds)
          // Newest first.
          for (let i = 1; i < state.items.length; i++) {
            expect(Date.parse(state.items[i - 1].sent_at)).toBeGreaterThanOrEqual(Date.parse(state.items[i].sent_at))
          }
          // `since` is the maximum sent_at among everything shown.
          const max = state.items.length === 0 ? null : Math.max(...state.items.map((a) => Date.parse(a.sent_at)))
          expect(state.since === null ? null : Date.parse(state.since)).toBe(max)
        })

        expect(new Set(notified).size).toBe(notified.length)
        const firstIds = new Set(sequence[0].map((a) => a.id))
        for (const id of notified) expect(firstIds.has(id)).toBe(false)
        const addedIds = everShown.map((a) => a.id)
        expect(new Set(addedIds).size).toBe(addedIds.length)
      }),
      { numRuns: 200 },
    )
  })

  it('does not change its inputs', () => {
    const prev: AnnouncementFeedState = { items: [], since: null }
    const incoming: Announcement[] = []
    mergeAnnouncements(prev, incoming)
    expect(prev).toEqual({ items: [], since: null })
  })
})
