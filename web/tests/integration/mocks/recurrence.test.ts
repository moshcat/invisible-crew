import { describe, expect, it } from 'vitest'
import { createSeriesCrewSeed } from '../../../src/mocks/data/seriesCrew.ts'
import { buildOccurrences, expandRecurrence } from '../../../src/mocks/recurrence.ts'
import { isBalanced, rosterCounts, rotateAssignments } from '../../../src/mocks/roster.ts'

describe('expandRecurrence', () => {
  it('expands a weekly rule from a start date that is not an occurrence', () => {
    const dates = expandRecurrence({
      freq: 'weekly',
      interval: 2,
      weekdays: ['sat', 'mon'],
      start_date: '2027-01-06', // a Wednesday
      until: null,
      count: 4,
    })
    expect(dates).toEqual(['2027-01-09', '2027-01-18', '2027-01-23', '2027-02-01'])
  })

  it('stops after an inclusive `until` for daily rules', () => {
    const dates = expandRecurrence({ freq: 'daily', interval: 3, start_date: '2027-01-01', until: '2027-01-10', count: null })
    expect(dates).toEqual(['2027-01-01', '2027-01-04', '2027-01-07', '2027-01-10'])
  })

  it('skips months that lack the day of month', () => {
    const dates = expandRecurrence({ freq: 'monthly', interval: 1, start_date: '2027-01-31', until: null, count: 3 })
    expect(dates).toEqual(['2027-01-31', '2027-03-31', '2027-05-31'])
  })
})

describe('buildOccurrences', () => {
  it('rebuilds the seeded series, including the moved meeting', () => {
    const [series] = createSeriesCrewSeed().series
    expect(buildOccurrences(series)).toEqual(series.occurrences)
  })
})

describe('rotateAssignments', () => {
  it('reproduces the contract roster from the mentors and their unavailable dates', () => {
    const seed = createSeriesCrewSeed()
    const [series] = seed.series
    const roster = Object.values(seed.rosters)[0]
    const dates = series.occurrences.map((o) => o.date)

    const assignments = rotateAssignments(roster.members, dates, '2027-01-01', [])
    expect(assignments).toEqual(roster.assignments)
    expect(rosterCounts(roster.members, assignments)).toEqual(roster.counts)
  })

  it('keeps past assignments and leaves a date empty when nobody is available', () => {
    const members = [
      { id: 'a', name: 'A', unavailable: ['2027-01-16'] },
      { id: 'b', name: 'B', unavailable: ['2027-01-16'] },
    ]
    const previous = [{ date: '2027-01-09', member_id: 'b', swapped: true }]
    const assignments = rotateAssignments(members, ['2027-01-09', '2027-01-16', '2027-01-23'], '2027-01-10', previous)
    expect(assignments).toEqual([
      { date: '2027-01-09', member_id: 'b', swapped: true },
      { date: '2027-01-16', member_id: null, swapped: false },
      { date: '2027-01-23', member_id: 'a', swapped: false },
    ])
    expect(isBalanced(rosterCounts(members, assignments))).toBe(true)
    expect(isBalanced({ a: 3, b: 1 })).toBe(false)
  })
})
