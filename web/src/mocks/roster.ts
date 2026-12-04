// Pure roster rotation for the Mock_Layer (docs/api.md, "Roster").
//
// Rules, applied to occurrences in date order:
// 1. A member is never assigned to a date on their `unavailable` list.
// 2. Among available members the lowest count so far wins. Ties go to the
//    next member in rotation order after the last assigned member.
// 3. With nobody available, `member_id` is `null`.

import type { RosterAssignment, RosterMember } from '../lib/api/contractTypes.ts'

/**
 * Assignments for `dates` (occurrence dates in order). Assignments before
 * `today` are kept from `previous` (swaps included). Every date from `today`
 * on is recomputed, so future swaps are cleared.
 */
export function rotateAssignments(
  members: readonly RosterMember[],
  dates: readonly string[],
  today: string,
  previous: readonly RosterAssignment[],
): RosterAssignment[] {
  if (members.length === 0) return []
  const kept = new Map(previous.filter((a) => a.date < today).map((a) => [a.date, a]))
  const counts = new Map(members.map((m) => [m.id, 0]))
  const index = new Map(members.map((m, i) => [m.id, i]))
  let last = -1
  const assignments: RosterAssignment[] = []

  for (const date of [...dates].sort()) {
    const past = kept.get(date)
    if (date < today) {
      if (past === undefined) continue
      assignments.push({ ...past })
      if (past.member_id !== null && counts.has(past.member_id)) {
        counts.set(past.member_id, (counts.get(past.member_id) ?? 0) + 1)
        last = index.get(past.member_id) ?? last
      }
      continue
    }

    const available = members.filter((m) => !m.unavailable.includes(date))
    if (available.length === 0) {
      assignments.push({ date, member_id: null, swapped: false })
      continue
    }
    const distance = (id: string) => ((index.get(id) ?? 0) - last - 1 + members.length) % members.length
    const chosen = [...available].sort(
      (a, b) => (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0) || distance(a.id) - distance(b.id),
    )[0]
    counts.set(chosen.id, (counts.get(chosen.id) ?? 0) + 1)
    last = index.get(chosen.id) ?? last
    assignments.push({ date, member_id: chosen.id, swapped: false })
  }
  return assignments
}

/** Assignment count of every current member over all `assignments`. */
export function rosterCounts(
  members: readonly RosterMember[],
  assignments: readonly RosterAssignment[],
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const member of members) counts[member.id] = 0
  for (const a of assignments) {
    if (a.member_id !== null && Object.hasOwn(counts, a.member_id)) counts[a.member_id] += 1
  }
  return counts
}

/** True when every member's count is within 1 of every other member's. */
export function isBalanced(counts: Record<string, number>): boolean {
  const values = Object.values(counts)
  if (values.length === 0) return true
  return Math.max(...values) - Math.min(...values) <= 1
}
