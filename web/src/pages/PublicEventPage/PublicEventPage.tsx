import { useParams } from 'react-router-dom'
import ErrorBoundary from '../../components/ErrorBoundary.tsx'
import { useCrew } from '../../lib/crew/crewContext.ts'
import { useToday } from '../../lib/hooks/useToday.ts'
import AnnouncementFeed from './AnnouncementFeed.tsx'
import AskBox from './AskBox.tsx'
import CalendarLink from './CalendarLink.tsx'
import CheckinForm from './CheckinForm.tsx'
import SeriesOccurrences from './SeriesOccurrences.tsx'
import TimelineView from './TimelineView.tsx'

/**
 * Public_Event_Page at `/:crew/e/:slug`. Single column at every width
 * (Requirement 5.9). The Language_Switcher comes from `CrewLayout`'s
 * `PageLayout`, so this page does not render its own.
 *
 * Every section has its own ErrorBoundary, so one failing section leaves the
 * others on screen. `SeriesOccurrences` mounts only for `kind: 'series'`, so a
 * program crew never calls `/series` (Requirements 1.9, 8.1, 8.6).
 */
export default function PublicEventPage() {
  const { slug = '' } = useParams()
  const { config } = useCrew()
  // Shares the Timeline_View's query (same key), so this sends no extra request.
  const timeZone = useToday(slug).data?.timezone
  const isSeries = config.kind === 'series'

  return (
    <section data-page="public-event" data-slug={slug} data-kind={config.kind} className="flex min-w-0 flex-col gap-6">
      <ErrorBoundary key={`timeline:${slug}`}>
        <TimelineView slug={slug} />
      </ErrorBoundary>
      {isSeries ? (
        <ErrorBoundary key={`series:${slug}`}>
          <SeriesOccurrences slug={slug} />
        </ErrorBoundary>
      ) : null}
      <ErrorBoundary key={`announcements:${slug}`}>
        <AnnouncementFeed slug={slug} timeZone={timeZone} />
      </ErrorBoundary>
      <ErrorBoundary key={`calendar:${slug}`}>
        <CalendarLink slug={slug} />
      </ErrorBoundary>
      {config.kind === 'program' ? (
        <ErrorBoundary key={`checkin:${slug}`}>
          <CheckinForm slug={slug} />
        </ErrorBoundary>
      ) : null}
      <ErrorBoundary key={`ask:${slug}`}>
        <AskBox slug={slug} />
      </ErrorBoundary>
    </section>
  )
}
