import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { validateRoster } from '../../../src/plugins/RosterPanel.tsx'
import type { AgendaItem, Recurrence, RecurrenceFreq, Weekday } from '../../../src/lib/api/contractTypes.ts'
import { validateExceptionForm, validateSeriesForm, type SeriesFormValues } from '../../../src/lib/validation/seriesValidation.ts'

// Feature: web, Property 26: Roster and series form validation accepts only in-bounds values
// **Validates: Requirements 12.3, 12.11, 14.5, 14.6**

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ALL_DAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

// ---------------------------------------------------------------------------
// Series form
// ---------------------------------------------------------------------------

const slugArb = fc.oneof(
  { weight: 6, arbitrary: fc.stringMatching(/^[a-z0-9]{1,6}(-[a-z0-9]{1,6}){0,3}$/) },
  { weight: 2, arbitrary: fc.constantFrom('', 'UPPER', 'a--b', '-a', 'a-', 'a b', 'a_b', 'é') },
)

const agendaItemArb = fc
  .record({ minutes: fc.integer({ min: 1, max: 700 }), over: fc.integer({ min: 0, max: 3 }), min: fc.option(fc.nat(), { nil: undefined }) })
  .map(({ minutes, over, min }): AgendaItem => {
    const item: AgendaItem = { title: 'Item', minutes }
    // `min_minutes` is mostly in bounds; `over` > 2 pushes it past `minutes`.
    if (min !== undefined) item.min_minutes = over > 2 ? minutes + over : min % (minutes + 1)
    return item
  })

const recurrenceArb: fc.Arbitrary<Recurrence> = fc
  .record({
    freq: fc.constantFrom<RecurrenceFreq>('daily', 'weekly', 'monthly'),
    interval: fc.integer({ min: -2, max: 6 }),
    weekdays: fc.oneof(
      fc.constant(undefined),
      fc.constant([] as Weekday[]),
      fc.subarray(ALL_DAYS, { minLength: 1 }),
    ),
    end: fc.constantFrom('until', 'count', 'both', 'none'),
    count: fc.integer({ min: -1, max: 560 }),
  })
  .map(({ freq, interval, weekdays, end, count }): Recurrence => {
    const r: Recurrence = {
      freq,
      interval,
      start_date: '2027-01-01',
      until: end === 'until' || end === 'both' ? '2027-06-30' : null,
      count: end === 'count' || end === 'both' ? count : null,
    }
    // `weekdays` is only ever present as a list for weekly; `[]` is the "empty" case.
    if (weekdays !== undefined && (freq === 'weekly' || weekdays.length > 0)) r.weekdays = weekdays
    return r
  })

const seriesArb = fc.record({ slug: slugArb, recurrence: recurrenceArb, agenda: fc.array(agendaItemArb, { minLength: 1, maxLength: 4 }) })

function seriesAccepted(slug: string, r: Recurrence, agenda: AgendaItem[]): boolean {
  const slugOk = SLUG.test(slug)
  const intervalOk = (r.interval as number) >= 1
  const weekdaysOk = r.freq === 'weekly' ? Array.isArray(r.weekdays) && r.weekdays.length > 0 : r.weekdays === undefined
  const hasUntil = r.until !== null && r.until !== undefined
  const hasCount = r.count !== null && r.count !== undefined
  const endOk = hasUntil !== hasCount && (!hasCount || (r.count as number >= 1 && (r.count as number) <= 520))
  const total = agenda.reduce((sum, a) => sum + a.minutes, 0)
  const agendaOk = agenda.every((a) => a.min_minutes === undefined || a.min_minutes <= a.minutes) && total >= 1 && total <= 1440
  return slugOk && intervalOk && weekdaysOk && endOk && agendaOk
}

describe('Property 26: form validation accepts only in-bounds values', () => {
  it('series form is accepted iff slug, interval, weekdays, until/count and agenda are in bounds', () => {
    fc.assert(
      fc.property(seriesArb, ({ slug, recurrence, agenda }) => {
        const values: SeriesFormValues = {
          slug,
          title: 'Kelas',
          timezone: 'Asia/Makassar',
          location: 'Lab',
          recurrence,
          start_time: '09:00',
          agenda,
        }
        const errors = validateSeriesForm(values)
        expect(Object.keys(errors).length === 0).toBe(seriesAccepted(slug, recurrence, agenda))
      }),
      { numRuns: 300 },
    )
  })

  it('exception form is accepted iff skip has no `to` and move has a valid `to`', () => {
    const toArb = fc.constantFrom<string | null | undefined>(undefined, null, '', '2027-02-07T09:00:00+08:00', '2027-02-07', 'tomorrow', '2027-13-07T09:00:00+08:00')
    fc.assert(
      fc.property(fc.constantFrom('skip', 'move'), toArb, (action, to) => {
        const errors = validateExceptionForm({ date: '2027-01-30', action, to })
        const hasTo = to !== undefined && to !== null && to.trim() !== ''
        const validTo = to === '2027-02-07T09:00:00+08:00'
        const accepted = action === 'skip' ? !hasTo : validTo
        expect(Object.keys(errors).length === 0).toBe(accepted)
      }),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// Roster form
// ---------------------------------------------------------------------------

const isoDay = (offset: number) => new Date(Date.UTC(2027, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10)

const datesArb = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 0, max: 5 }).map((n) => Array.from({ length: n }, (_, i) => isoDay(i))) },
  // Around the 366 unique-dates limit, with duplicates that must not count twice.
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.integer({ min: 364, max: 368 }), fc.integer({ min: 0, max: 3 }))
      .map(([n, dup]) => [...Array.from({ length: n }, (_, i) => isoDay(i)), ...Array.from({ length: dup }, (_, i) => isoDay(i))]),
  },
)

const nameArb = fc.oneof(
  { weight: 7, arbitrary: fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 80 }) },
  { weight: 1, arbitrary: fc.constant('') },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme-ascii', minLength: 81, maxLength: 90 }) },
)

const rosterArb = fc
  .oneof(
    { weight: 5, arbitrary: fc.integer({ min: 0, max: 5 }) },
    { weight: 1, arbitrary: fc.integer({ min: 99, max: 101 }) },
  )
  .chain((count) =>
    fc.tuple(
      ...Array.from({ length: count }, (_, i) =>
        fc.record({
          id: fc.oneof(
            { weight: 8, arbitrary: fc.constant(`m${i}`) },
            { weight: 1, arbitrary: fc.constantFrom('m0', 'm1') },
            { weight: 1, arbitrary: fc.constantFrom('', 'M1', 'a b', 'x--y', '-x') },
          ),
          name: nameArb,
          unavailable: i < 3 ? datesArb : fc.constant<string[]>([]),
        }),
      ),
    ),
  )

function rosterAccepted(members: Array<{ id: string; name: string; unavailable: string[] }>): boolean {
  const ids = members.map((m) => m.id)
  return (
    members.length >= 1 &&
    members.length <= 100 &&
    ids.every((id) => SLUG.test(id)) &&
    new Set(ids).size === ids.length &&
    members.every((m) => m.name.length >= 1 && m.name.length <= 80 && new Set(m.unavailable).size <= 366)
  )
}

describe('Property 26: roster form', () => {
  it('is accepted iff ids are unique slugs, names 1-80 chars, 1-100 members, at most 366 unique dates', () => {
    fc.assert(
      fc.property(rosterArb, (members) => {
        expect(validateRoster(members).valid).toBe(rosterAccepted(members))
      }),
      { numRuns: 200 },
    )
  })
})
