import ErrorState from '../../components/ErrorState.tsx'
import Icon from '../../components/Icon.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { formatDate, formatTime, t, useLocale } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import type { Occurrence, RosterResponse, Series } from '../../lib/api/contractTypes.ts'
import { useCrew } from '../../lib/crew/crewContext.ts'
import { buildSeriesRows, isRosterEnabled, todayIn, useRoster, useSeries } from '../../lib/hooks/useSeries.ts'
import MentorOnDuty from './MentorOnDuty.tsx'

type SeriesOccurrencesProps = {
  slug: string
}

/**
 * Upcoming occurrences of a series on the Public_Event_Page, with moved and
 * skipped rows and, when the crew enables the roster, the member on duty for
 * each occurrence (Requirement 8). Hidden when the backend answers
 * `kind_not_supported` (Requirement 8.7). Mount only for `kind: 'series'`.
 */
export default function SeriesOccurrences({ slug }: SeriesOccurrencesProps) {
  useLocale()
  const { config } = useCrew()
  const rosterEnabled = isRosterEnabled(config)
  const seriesQuery = useSeries(slug)
  const rosterQuery = useRoster(slug, rosterEnabled)

  if (isApiError(seriesQuery.error) && seriesQuery.error.code === 'kind_not_supported') return null

  const series = seriesQuery.data

  return (
    <section aria-labelledby="series-heading" className="flex min-w-0 flex-col gap-4">
      <h2 id="series-heading" className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="calendar" className="size-5 text-link" />
        {t('series.title')}
      </h2>
      {series === undefined ? (
        seriesQuery.isError ? (
          isApiError(seriesQuery.error) && seriesQuery.error.code === 'not_found' ? (
            <ErrorState code="not_found" />
          ) : (
            <ErrorState error={seriesQuery.error} onRetry={() => void seriesQuery.refetch()} />
          )
        ) : (
          <LoadingState />
        )
      ) : (
        <SeriesBody
          series={series}
          roster={rosterEnabled ? rosterQuery.data : undefined}
          rosterError={
            rosterEnabled &&
            rosterQuery.isError &&
            !(isApiError(rosterQuery.error) && rosterQuery.error.code === 'kind_not_supported')
              ? rosterQuery.error
              : undefined
          }
          onRosterRetry={() => void rosterQuery.refetch()}
        />
      )}
    </section>
  )
}

type SeriesBodyProps = {
  series: Series
  roster: RosterResponse | undefined
  rosterError: unknown
  onRosterRetry: () => void
}

function SeriesBody({ series, roster, rosterError, onRosterRetry }: SeriesBodyProps) {
  const rows = buildSeriesRows(series, todayIn(series.timezone))

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm font-medium break-words text-fg-secondary">{series.title}</p>
      {rosterError !== undefined && <ErrorState error={rosterError} onRetry={onRosterRetry} />}
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-line-strong bg-code p-5 text-base text-fg-secondary">
          {t('series.empty')}
        </p>
      ) : (
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {rows.map((row) =>
            row.type === 'skipped' ? (
              <SkippedRow key={`skip:${row.date}`} date={row.date} />
            ) : (
              <OccurrenceRow
                key={`occ:${row.date}`}
                occurrence={row.occurrence}
                timeZone={series.timezone}
                location={series.location}
                roster={roster}
              />
            ),
          )}
        </ol>
      )}
    </div>
  )
}

type OccurrenceRowProps = {
  occurrence: Occurrence
  timeZone: string
  location: string
  roster: RosterResponse | undefined
}

function OccurrenceRow({ occurrence, timeZone, location, roster }: OccurrenceRowProps) {
  const moved = occurrence.moved_from !== null
  return (
    <li
      data-row="occurrence"
      data-date={occurrence.date}
      data-moved={moved ? 'true' : undefined}
      className={`flex min-w-0 flex-col gap-1.5 rounded-md border p-4 text-fg ${
        moved ? 'border-warning/50 bg-warning/10' : 'border-line bg-code hover:border-line-strong'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 font-display text-base font-semibold">
          <time dateTime={occurrence.date}>{formatDate(occurrence.date)}</time>
        </p>
        {moved && (
          <span className="shrink-0 rounded-full border border-warning/50 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
            {t('series.moved')}
          </span>
        )}
      </div>
      {occurrence.moved_from !== null && (
        <p className="text-sm text-warning">
          {t('series.moved_from', { date: formatDate(occurrence.moved_from) })}
        </p>
      )}
      <p className="font-mono text-sm text-fg-secondary">
        <time dateTime={occurrence.start}>{formatTime(occurrence.start, timeZone)}</time>
        {'–'}
        <time dateTime={occurrence.end}>{formatTime(occurrence.end, timeZone)}</time>
      </p>
      {location !== '' && (
        <p className="flex items-center gap-1 text-sm break-words text-fg-muted">
          <Icon name="pin" className="size-3.5" />
          <span className="sr-only">{t('series.location')} </span>
          {location}
        </p>
      )}
      {roster !== undefined && <MentorOnDuty date={occurrence.date} roster={roster} />}
    </li>
  )
}

function SkippedRow({ date }: { date: string }) {
  return (
    <li
      data-row="skipped"
      data-date={date}
      className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-md border border-dashed border-line-strong bg-transparent p-4 text-fg-muted"
    >
      <p className="min-w-0 font-display text-base line-through">
        <time dateTime={date}>{formatDate(date)}</time>
      </p>
      <span className="shrink-0 rounded-full border border-line-strong bg-panel px-2 py-0.5 text-sm font-medium text-fg">
        {t('series.skipped')}
      </span>
    </li>
  )
}
