import { t } from '../../i18n/index.ts'
import type { RosterAssignment, RosterResponse } from '../../lib/api/contractTypes.ts'

type MentorOnDutyProps = {
  /** The occurrence date to show the member on duty for. */
  date: string
  roster: RosterResponse
}

/**
 * The roster member on duty for one occurrence date, labeled with the `role`
 * from the response (Requirement 8.4). An assignment with `member_id: null`
 * shows the translated "no one available" label (Requirement 8.5). Dates with
 * no assignment in the response show nothing.
 */
export default function MentorOnDuty({ date, roster }: MentorOnDutyProps) {
  const assignment: RosterAssignment | undefined = roster.assignments.find((a) => a.date === date)
  if (assignment === undefined) return null

  if (assignment.member_id === null) {
    return (
      <p data-on-duty="none" className="text-sm font-medium text-amber-900">
        {t('roster_duty.none_available', { role: roster.role })}
      </p>
    )
  }

  const member = roster.members.find((m) => m.id === assignment.member_id)
  const name = member?.name ?? assignment.member_id
  return (
    <p data-on-duty={assignment.member_id} className="text-sm break-words">
      {t('roster_duty.on_duty', { role: roster.role, name })}
      {assignment.swapped && <span className="text-gray-600"> ({t('roster_duty.swapped')})</span>}
    </p>
  )
}
