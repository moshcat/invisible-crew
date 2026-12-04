// Pure timeline logic for the Mock_Layer: session states, today's status and
// the two delay plans of `POST /events/{slug}/delay` (docs/api.md, "Live
// timeline and delays").

import type { DelayPlan, SessionState, TodayStatus } from '../lib/api/contractTypes.ts'
import { addMinutes, formatIso, MINUTE_MS } from './time.ts'

/** A scheduled session as the mocks store it. `min_minutes` is the compress floor. */
export type MockSession = {
  id: string
  title: string
  start: string
  end: string
  location: string
  min_minutes: number
}

export function sessionState(session: Pick<MockSession, 'start' | 'end'>, nowMs: number): SessionState {
  if (Date.parse(session.end) <= nowMs) return 'done'
  if (Date.parse(session.start) <= nowMs) return 'live'
  return 'upcoming'
}

/** `none` without sessions, else `upcoming`, `live` or `ended` relative to `nowMs`. */
export function todayStatus(sessions: readonly MockSession[], nowMs: number): TodayStatus {
  if (sessions.length === 0) return 'none'
  const first = Math.min(...sessions.map((s) => Date.parse(s.start)))
  const last = Math.max(...sessions.map((s) => Date.parse(s.end)))
  if (nowMs < first) return 'upcoming'
  if (nowMs >= last) return 'ended'
  return 'live'
}

/** Sessions that have not ended yet, in start order. The first one may be live. */
export function remainingSessions(sessions: readonly MockSession[], nowMs: number): MockSession[] {
  return sessions
    .filter((s) => Date.parse(s.end) > nowMs)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}

/**
 * `shift`: every remaining session moves `minutes` later and keeps its length.
 * `remaining` must not be empty.
 */
export function planShift(remaining: readonly MockSession[], minutes: number, offset: string): DelayPlan {
  const sessions = remaining.map((s) => ({
    id: s.id,
    start: addMinutes(s.start, minutes, offset),
    end: addMinutes(s.end, minutes, offset),
  }))
  return { sessions, ends_at: sessions[sessions.length - 1].end, overrun_minutes: minutes }
}

/**
 * `compress`: the first remaining session starts `minutes` later, then each
 * session is shortened by as much of its lateness as its `min_minutes` floor
 * allows, front to back. Lateness that cannot be absorbed is pushed to the end
 * and reported as `overrun_minutes`. Gaps between sessions absorb lateness too.
 * `remaining` must not be empty.
 */
export function planCompress(remaining: readonly MockSession[], minutes: number, offset: string): DelayPlan {
  let cursor = Date.parse(remaining[0].start) + minutes * MINUTE_MS
  const sessions = remaining.map((s) => {
    const originalStart = Date.parse(s.start)
    const length = Math.round((Date.parse(s.end) - originalStart) / MINUTE_MS)
    const start = Math.max(cursor, originalStart)
    const lateness = Math.round((start - originalStart) / MINUTE_MS)
    const slack = Math.max(0, length - s.min_minutes)
    const cut = Math.min(slack, lateness)
    const end = start + (length - cut) * MINUTE_MS
    cursor = end
    return { id: s.id, start: formatIso(start, offset), end: formatIso(end, offset) }
  })

  const originalEnd = Date.parse(remaining[remaining.length - 1].end)
  const overrun = Math.max(0, Math.round((cursor - originalEnd) / MINUTE_MS))
  return { sessions, ends_at: sessions[sessions.length - 1].end, overrun_minutes: overrun }
}
