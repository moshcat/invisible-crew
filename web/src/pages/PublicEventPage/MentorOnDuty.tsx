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
      <p data-on-duty="none" className="mt-1 border-t border-line pt-2 text-sm font-medium text-warning">
        {t('roster_duty.none_available', { role: roster.role })}
      </p>
    )
  }

  const member = roster.members.find((m) => m.id === assignment.member_id)
  const name = member?.name ?? assignment.member_id
  return (
    <p
      data-on-duty={assignment.member_id}
      className="mt-1 flex items-center gap-2 border-t border-line pt-2 text-sm break-words text-fg-secondary"
    >
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/20 font-display text-xs font-semibold text-link"
      >
        {Array.from(name)[0]?.toLocaleUpperCase() ?? ''}
      </span>
      {t('roster_duty.on_duty', { role: roster.role, name })}
      {assignment.swapped && <span className="text-fg-muted"> ({t('roster_duty.swapped')})</span>}
    </p>
  )
}
