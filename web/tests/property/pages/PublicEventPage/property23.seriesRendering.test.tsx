// Feature: web, Property 23: Occurrence and roster rendering reflect the data exactly
// **Validates: Requirements 8.2, 8.3, 8.4, 8.5**
//
// The Series and Roster responses are put in the React Query cache (staleTime Infinity),
// so the real SeriesOccurrences / MentorOnDuty components render them without a network call.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyLocale, formatDate, t } from '../../../../src/i18n/index.ts'
import type { CrewConfig, RosterResponse, Series, SeriesException } from '../../../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../../../src/lib/crew/crewContext.ts'
import { buildSeriesRows, rosterQueryKey, seriesQueryKey } from '../../../../src/lib/hooks/useSeries.ts'
import SeriesOccurrences from '../../../../src/pages/PublicEventPage/SeriesOccurrences.tsx'

const BASE = 'https://crew.test/p23'
const SLUG = 'demo'

const config: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha',
  kind: 'series',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: ['roster'],
  plugins: [{ id: 'roster', config: {} }],
}

// Dates far in the future, so no skipped row is dropped as "in the past".
function dateOf(day: number): string {
  return new Date(Date.UTC(2100, 0, 1) + day * 86_400_000).toISOString().slice(0, 10)
}

type ItemKind = 'plain' | 'moved' | 'skip' | 'move_exception'

const item = fc.record({
  day: fc.integer({ min: 0, max: 3000 }),
  kind: fc.constantFrom<ItemKind>('plain', 'moved', 'skip', 'move_exception'),
  movedDay: fc.integer({ min: 0, max: 3000 }),
  assignee: fc.integer({ min: -1, max: 3 }),
  swapped: fc.boolean(),
})

const scenario = fc.record({
  items: fc.uniqueArray(item, { selector: (i) => i.day, maxLength: 12 }),
  memberNames: fc.array(fc.stringMatching(/^[A-Za-z]{1,8}$/), { minLength: 1, maxLength: 4 }),
  role: fc.stringMatching(/^[a-z]{3,8}$/),
})

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('Property 23: occurrence and roster rendering', () => {
  it('marks moved rows, shows skipped dates as skipped rows, and names the member on duty', () => {
    fc.assert(
      fc.property(scenario, ({ items, memberNames, role }) => {
        const occurrences = items
          .filter((i) => i.kind === 'plain' || i.kind === 'moved')
          .map((i) => ({
            date: dateOf(i.day),
            start: `${dateOf(i.day)}T10:00:00+00:00`,
            end: `${dateOf(i.day)}T11:00:00+00:00`,
            moved_from: i.kind === 'moved' ? dateOf(i.movedDay) : null,
          }))
        const exceptions: SeriesException[] = items
          .filter((i) => i.kind === 'skip' || i.kind === 'move_exception')
          .map((i) =>
            i.kind === 'skip'
              ? { date: dateOf(i.day), action: 'skip' as const }
              : { date: dateOf(i.day), action: 'move' as const, to: `${dateOf(i.day)}T12:00:00+00:00` },
          )
        const series: Series = {
          slug: SLUG,
          title: 'Weekly sync',
          timezone: 'UTC',
          location: '',
          recurrence: { freq: 'weekly', interval: 1, weekdays: ['mon'], start_date: dateOf(0), until: null, count: 5 },
          start_time: '10:00',
          agenda: [],
          exceptions,
          occurrences,
          occurrence_count: occurrences.length,
        }
        const members = memberNames.map((name, index) => ({ id: `m${index}`, name: `N${index}-${name}`, unavailable: [] }))
        const assignmentFor = new Map(
          items.filter((i) => i.kind === 'plain' || i.kind === 'moved').map((i) => [dateOf(i.day), i]),
        )
        const roster: RosterResponse = {
          role,
          members,
          assignments: occurrences.map((o) => {
            const spec = assignmentFor.get(o.date)!
            const member = spec.assignee >= 0 ? members[spec.assignee] : undefined
            return { date: o.date, member_id: member?.id ?? null, swapped: spec.swapped }
          }),
          counts: {},
          balanced: true,
        }

        // The pure row builder agrees with the data.
        const rows = buildSeriesRows(series, null)
        expect(rows.filter((r) => r.type === 'skipped').map((r) => r.date).sort()).toEqual(
          exceptions.filter((e) => e.action === 'skip').map((e) => e.date).sort(),
        )

        const queryClient = new QueryClient({
          defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
        })
        queryClient.setQueryData(seriesQueryKey('alpha', SLUG), series)
        queryClient.setQueryData(rosterQueryKey('alpha', SLUG), roster)

        const view = render(
          <QueryClientProvider client={queryClient}>
            <CurrentCrewContext.Provider value={{ crew: 'alpha', baseUrl: BASE, config }}>
              <SeriesOccurrences slug={SLUG} />
            </CurrentCrewContext.Provider>
          </QueryClientProvider>,
        )
        try {
          const root = view.container

          // 8.3: every skip date is a skipped row and never an occurrence row.
          const skipDates = exceptions.filter((e) => e.action === 'skip').map((e) => e.date)
          const skippedRows = [...root.querySelectorAll('li[data-row="skipped"]')]
          expect(skippedRows.map((r) => r.getAttribute('data-date')).sort()).toEqual([...skipDates].sort())
          for (const date of skipDates) {
            expect(root.querySelector(`li[data-row="occurrence"][data-date="${date}"]`)).toBeNull()
          }

          const occurrenceRows = [...root.querySelectorAll('li[data-row="occurrence"]')]
          expect(occurrenceRows).toHaveLength(occurrences.length)

          for (const occurrence of occurrences) {
            const row = root.querySelector(`li[data-row="occurrence"][data-date="${occurrence.date}"]`)!
            expect(row).not.toBeNull()

            // 8.2: moved if and only if moved_from is not null, with the original date shown.
            const movedText = occurrence.moved_from === null ? null : t('series.moved_from', { date: formatDate(occurrence.moved_from) })
            expect(row.getAttribute('data-moved') === 'true').toBe(occurrence.moved_from !== null)
            if (movedText === null) {
              expect(row.textContent).not.toContain(t('series.moved'))
            } else {
              expect(row.textContent).toContain(movedText)
            }

            // 8.4, 8.5: the member on duty, or the "no one available" label.
            const assignment = roster.assignments.find((a) => a.date === occurrence.date)!
            const duty = row.querySelector('[data-on-duty]')!
            expect(duty).not.toBeNull()
            if (assignment.member_id === null) {
              expect(duty.getAttribute('data-on-duty')).toBe('none')
              expect(duty.textContent).toBe(t('roster_duty.none_available', { role }))
            } else {
              const member = members.find((m) => m.id === assignment.member_id)!
              expect(duty.getAttribute('data-on-duty')).toBe(member.id)
              expect(duty.textContent).toContain(t('roster_duty.on_duty', { role, name: member.name }))
            }
          }
        } finally {
          view.unmount()
        }
      }),
      { numRuns: 100 },
    )
  }, 120_000)
})
