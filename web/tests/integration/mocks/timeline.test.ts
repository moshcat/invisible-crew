import { describe, expect, it } from 'vitest'
import { planCompress, planShift, remainingSessions, sessionState, todayStatus, type MockSession } from '../../../src/mocks/timeline.ts'

const OFFSET = '+08:00'
const at = (time: string) => `2026-12-10T${time}:00${OFFSET}`

// Remaining debate sessions of the docs/api.md delay example (14:25 WITA).
const remaining: MockSession[] = [
  { id: 's_7', title: 'Segmen 2', start: at('14:25'), end: at('14:55'), location: 'Aula', min_minutes: 25 },
  { id: 's_8', title: 'Segmen 3', start: at('14:55'), end: at('15:30'), location: 'Aula', min_minutes: 30 },
  { id: 's_9', title: 'Penutup', start: at('15:30'), end: at('15:40'), location: 'Aula', min_minutes: 10 },
  { id: 's_10', title: 'Foto', start: at('15:40'), end: at('16:00'), location: 'Aula', min_minutes: 15 },
]

describe('delay plans', () => {
  it('shift matches the contract example', () => {
    expect(planShift(remaining, 15, OFFSET)).toEqual({
      sessions: [
        { id: 's_7', start: at('14:40'), end: at('15:10') },
        { id: 's_8', start: at('15:10'), end: at('15:45') },
        { id: 's_9', start: at('15:45'), end: at('15:55') },
        { id: 's_10', start: at('15:55'), end: at('16:15') },
      ],
      ends_at: at('16:15'),
      overrun_minutes: 15,
    })
  })

  it('compress matches the contract example and keeps the planned end', () => {
    expect(planCompress(remaining, 15, OFFSET)).toEqual({
      sessions: [
        { id: 's_7', start: at('14:40'), end: at('15:05') },
        { id: 's_8', start: at('15:05'), end: at('15:35') },
        { id: 's_9', start: at('15:35'), end: at('15:45') },
        { id: 's_10', start: at('15:45'), end: at('16:00') },
      ],
      ends_at: at('16:00'),
      overrun_minutes: 0,
    })
  })

  it('compress never goes below min_minutes and reports the overrun', () => {
    const plan = planCompress(remaining, 25, OFFSET)
    const lengths = plan.sessions.map((s) => (Date.parse(s.end) - Date.parse(s.start)) / 60_000)
    expect(lengths).toEqual([25, 30, 10, 15])
    expect(plan.overrun_minutes).toBe(10)
    expect(plan.ends_at).toBe(at('16:10'))
  })
})

describe('session states and status', () => {
  it('derives done, live and upcoming from the clock', () => {
    const now = Date.parse(at('15:00'))
    expect(remaining.map((s) => sessionState(s, now))).toEqual(['done', 'live', 'upcoming', 'upcoming'])
    expect(remainingSessions(remaining, now).map((s) => s.id)).toEqual(['s_8', 's_9', 's_10'])
  })

  it('reports none, upcoming, live and ended', () => {
    expect(todayStatus([], Date.parse(at('15:00')))).toBe('none')
    expect(todayStatus(remaining, Date.parse(at('14:00')))).toBe('upcoming')
    expect(todayStatus(remaining, Date.parse(at('15:00')))).toBe('live')
    expect(todayStatus(remaining, Date.parse(at('16:00')))).toBe('ended')
  })
})
