import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import ErrorState from '../../components/ErrorState.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { formatDate, t, useLocale } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { getCheckinCode } from '../../lib/api/contractApi.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import { organizerMeta } from '../../lib/auth/organizerAuth.ts'

/** React Query key of today's check-in code. Built from the crew and slug only, never the token. */
export function checkinCodeQueryKey(crew: string, slug: string) {
  return [crew, 'events', slug, 'checkin-code'] as const
}

/** Time of day written in the ISO string, i.e. the event's own offset. */
function timeOfDay(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(iso)?.[1] ?? iso
}

const TERMINAL_CODES: readonly string[] = ['no_event_today', 'program_not_confirmed']

function nextDateOf(error: unknown): string | null {
  if (!isApiError(error) || error.code !== 'no_event_today') return null
  const details = error.details
  if (typeof details !== 'object' || details === null) return null
  const value = (details as Record<string, unknown>).next_date
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * Check-in screen for the Organizer (Requirement 16.1, 16.2). Shows today's
 * code and window in large type for display at the venue.
 */
export default function CheckinPanel({ slug }: { slug: string }) {
  useLocale()
  const ctx = useApiContext()
  const headingId = useId()

  const query = useQuery({
    queryKey: checkinCodeQueryKey(ctx.crew, slug),
    queryFn: ({ signal }) => getCheckinCode({ ...ctx, signal }, slug),
    meta: organizerMeta(ctx.crew),
  })

  let body
  if (query.isPending) {
    body = <LoadingState />
  } else if (query.isError) {
    const code = isApiError(query.error) ? query.error.code : null
    const nextDate = nextDateOf(query.error)
    body =
      code !== null && TERMINAL_CODES.includes(code) ? (
        <div className="flex flex-col gap-2">
          <ErrorState code={code} />
          {nextDate !== null && (
            <p className="text-base text-gray-700">{t('timeline.next_date', { date: formatDate(nextDate) })}</p>
          )}
        </div>
      ) : (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      )
  } else {
    const { code, opens_at, closes_at } = query.data
    body = (
      <div className="flex flex-col gap-4 rounded-md border border-gray-300 bg-white p-4">
        <div className="flex flex-col gap-1">
          <p className="text-base font-medium">{t('checkin.code_label')}</p>
          <p data-testid="checkin-code" className="font-mono text-6xl font-bold tracking-widest text-gray-900">
            {code}
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <div className="flex flex-col">
            <dt className="text-base font-medium">{t('checkin.opens_at')}</dt>
            <dd className="text-3xl font-semibold">
              <time dateTime={opens_at}>{timeOfDay(opens_at)}</time>
            </dd>
          </div>
          <div className="flex flex-col">
            <dt className="text-base font-medium">{t('checkin.closes_at')}</dt>
            <dd className="text-3xl font-semibold">
              <time dateTime={closes_at}>{timeOfDay(closes_at)}</time>
            </dd>
          </div>
        </dl>
      </div>
    )
  }

  return (
    <section aria-labelledby={headingId} data-panel="checkin" className="flex flex-col gap-4">
      <h3 id={headingId} className="text-lg font-semibold">
        {t('checkin.heading')}
      </h3>
      <p className="text-base text-gray-700">{t('checkin.intro')}</p>
      {body}
    </section>
  )
}
