import ErrorState from '../../components/ErrorState.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { formatDate, formatTime, t, useLocale, type MessageKey } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import type { AppliedDelay, SessionState, TodayResponse, TodaySession } from '../../lib/api/contractTypes.ts'
import { useToday } from '../../lib/hooks/useToday.ts'

const STATE_LABEL: Record<SessionState, MessageKey> = {
  done: 'timeline.state.done',
  live: 'timeline.state.live',
  upcoming: 'timeline.state.upcoming',
}

// Each state has its own text label; the colors only repeat it (Requirement 5.3).
const STATE_BADGE: Record<SessionState, string> = {
  done: 'border-gray-300 bg-gray-100 text-gray-700',
  live: 'border-green-700 bg-green-700 text-white',
  upcoming: 'border-blue-300 bg-blue-50 text-blue-900',
}

const STATE_ROW: Record<SessionState, string> = {
  done: 'border-gray-200 bg-white text-gray-600',
  live: 'border-green-700 bg-green-50 text-gray-900',
  upcoming: 'border-gray-200 bg-white text-gray-900',
}

const PLAN_LABEL: Record<AppliedDelay['plan'], MessageKey> = {
  shift: 'timeline.delay_plan.shift',
  compress: 'timeline.delay_plan.compress',
}

type TimelineViewProps = {
  slug: string
}

/**
 * Timeline_View of the Public_Event_Page: today's sessions with their live
 * state, polled every 30 seconds (Requirement 5). Session titles and locations
 * are data values and are shown as they are.
 */
export default function TimelineView({ slug }: TimelineViewProps) {
  useLocale()
  const query = useToday(slug)
  const data = query.data

  return (
    <section aria-labelledby="timeline-heading" className="flex min-w-0 flex-col gap-4">
      <h2 id="timeline-heading" className="text-xl font-semibold">
        {t('timeline.title')}
      </h2>
      {data === undefined ? (
        query.isError ? (
          <TimelineError error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState />
        )
      ) : (
        <>
          {query.isRefetchError && (
            <p
              role="status"
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              {t('timeline.stale')}
            </p>
          )}
          <TimelineBody today={data} />
        </>
      )}
    </section>
  )
}

function TimelineError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  // `not_found` (unknown slug or a draft program) does not change on retry (Requirement 5.7).
  if (isApiError(error) && error.code === 'not_found') return <ErrorState code="not_found" />
  return <ErrorState error={error} onRetry={onRetry} />
}

function TimelineBody({ today }: { today: TodayResponse }) {
  if (today.status === 'none') {
    return (
      <div className="flex flex-col gap-1 rounded-md border border-gray-200 bg-gray-50 p-4 text-base">
        <p className="font-medium">{t('timeline.none')}</p>
        {today.next_date !== null && (
          <p className="text-gray-700">{t('timeline.next_date', { date: formatDate(today.next_date) })}</p>
        )}
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-base text-gray-700">
        <span className="font-medium break-words text-gray-900">{today.title}</span>
        {' · '}
        <time dateTime={today.date}>{formatDate(today.date)}</time>
      </p>
      {today.status === 'ended' && (
        <p className="rounded-md border border-gray-300 bg-gray-100 px-3 py-2 text-base font-medium text-gray-800">
          {t('timeline.ended')}
        </p>
      )}
      {today.delay !== null && <DelayBanner delay={today.delay} timeZone={today.timezone} />}
      <ol className="flex flex-col gap-3">
        {today.sessions.map((session) => (
          <SessionRow key={session.id} session={session} timeZone={today.timezone} />
        ))}
      </ol>
    </div>
  )
}

function DelayBanner({ delay, timeZone }: { delay: AppliedDelay; timeZone: string }) {
  return (
    <div
      data-testid="delay-banner"
      className="flex flex-col gap-1 rounded-md border border-amber-400 bg-amber-50 p-4 text-base text-amber-950"
    >
      <p className="font-medium">{t('timeline.delay', { minutes: delay.minutes })}</p>
      <p>{t(PLAN_LABEL[delay.plan])}</p>
      <p className="text-sm">
        {t('timeline.delay_applied_at', { time: formatTime(delay.applied_at, timeZone) })}
      </p>
    </div>
  )
}

function SessionRow({ session, timeZone }: { session: TodaySession; timeZone: string }) {
  const { state } = session
  return (
    <li
      data-state={state}
      aria-current={state === 'live' ? 'time' : undefined}
      className={`flex min-w-0 flex-col gap-2 rounded-md border p-3 ${state === 'live' ? 'border-2' : ''} ${STATE_ROW[state]}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-base font-medium break-words">{session.title}</p>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-sm font-medium ${STATE_BADGE[state]}`}>
          {t(STATE_LABEL[state])}
        </span>
      </div>
      <p className="text-sm">
        <time dateTime={session.start}>{formatTime(session.start, timeZone)}</time>
        {'–'}
        <time dateTime={session.end}>{formatTime(session.end, timeZone)}</time>
      </p>
      {session.location !== '' && (
        <p className="text-sm break-words">
          <span className="sr-only">{t('timeline.location')} </span>
          {session.location}
        </p>
      )}
    </li>
  )
}
