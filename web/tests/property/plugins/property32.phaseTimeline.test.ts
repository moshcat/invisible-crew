import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { orderPhasesWithCurrent } from '../../../src/plugins/PhasesPanel.tsx'

// Feature: web, Property 32: Phase timeline is ordered and marks exactly the current phase
// **Validates: Requirements 14.12**

const DAY_MS = 86_400_000
const BASE = Date.UTC(2026, 0, 1)

const isoDay = (offset: number) => new Date(BASE + offset * DAY_MS).toISOString().slice(0, 10)

const phaseArb = fc
  .record({ id: fc.uuid(), title: fc.string({ maxLength: 12 }), start: fc.integer({ min: 0, max: 400 }), length: fc.integer({ min: 0, max: 60 }) })
  .map(({ id, title, start, length }) => ({ id, title, start_date: isoDay(start), end_date: isoDay(start + length) }))

describe('Property 32: phase timeline order and current marker', () => {
  it('orders by start_date and marks exactly the phase whose range contains now', () => {
    fc.assert(
      fc.property(
        fc.array(phaseArb, { maxLength: 8 }),
        fc.integer({ min: -10, max: 480 }),
        fc.integer({ min: 0, max: DAY_MS - 1 }),
        (phases, nowDay, msOfDay) => {
          const now = new Date(BASE + nowDay * DAY_MS + msOfDay)
          const today = isoDay(nowDay)
          const input = structuredClone(phases)
          const rows = orderPhasesWithCurrent(phases, now, 'UTC')

          expect(phases).toEqual(input)
          expect(rows).toHaveLength(phases.length)
          // Ordered by start_date and a permutation of the input.
          const starts = rows.map((r) => r.phase.start_date)
          expect(starts).toEqual([...starts].sort())
          expect(rows.map((r) => r.phase.id).sort()).toEqual(phases.map((p) => p.id).sort())

          // Exactly the phase containing "now" is current, and no other.
          const containing = rows.filter((r) => r.phase.start_date <= today && today <= r.phase.end_date)
          const current = rows.filter((r) => r.current)
          expect(current.length).toBe(containing.length === 0 ? 0 : 1)
          if (containing.length > 0) expect(current[0].phase).toBe(containing[0].phase)
          for (const r of current) {
            expect(r.phase.start_date <= today && today <= r.phase.end_date).toBe(true)
          }
        },
      ),
      { numRuns: 200 },
    )
  })
})
