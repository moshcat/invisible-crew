import type { ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import ErrorBoundary from '../../components/ErrorBoundary.tsx'
import { useCrew } from '../../lib/crew/crewContext.ts'
import { useToday } from '../../lib/hooks/useToday.ts'
import AnnouncementFeed from './AnnouncementFeed.tsx'
import AskBox from './AskBox.tsx'
import CalendarLink from './CalendarLink.tsx'
import { isFeatureEnabled } from '../../lib/features.ts'
import CheckinForm from './CheckinForm.tsx'
import EventHero from './EventHero.tsx'
import SeriesOccurrences from './SeriesOccurrences.tsx'
import TimelineView from './TimelineView.tsx'

/**
 * Public_Event_Page at `/:crew/e/:slug`. One column on phones (Requirement 5.9);
 * from `lg:` the schedule sits on the left and the attendee actions on the
 * right. The Language_Switcher comes from `CrewLayout`'s `PageLayout`.
 *
 * Every section has its own ErrorBoundary, so one failing section leaves the
 * others on screen. `SeriesOccurrences` mounts only for `kind: 'series'`, so a
 * program crew never calls `/series` (Requirements 1.9, 8.1, 8.6).
 */
export default function PublicEventPage() {
  const { slug = '' } = useParams()
  const { config } = useCrew()
  // Shares the Timeline_View's query (same key), so this sends no extra request.
  const today = useToday(slug)
  const timeZone = today.data?.timezone
  const isSeries = config.kind === 'series'
  // The backend has no check-in endpoint yet; the form waits for `checkin`.
  const showCheckin = config.kind === 'program' && isFeatureEnabled('checkin')

  return (
    <section data-page="public-event" data-slug={slug} data-kind={config.kind} className="flex min-w-0 flex-col gap-4">
      <ErrorBoundary key={`hero:${slug}`}>
        <EventHero today={today.data} />
      </ErrorBoundary>

      {/* Phones: one column in the `order-*` sequence. lg: two columns. */}
      <div className="flex min-w-0 flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          <Card order="order-1" boundaryKey={`timeline:${slug}`}>
            <TimelineView slug={slug} />
          </Card>
          {isSeries && (
            <Card order="order-4" boundaryKey={`series:${slug}`}>
              <SeriesOccurrences slug={slug} />
            </Card>
          )}
        </div>

        <div className="contents lg:sticky lg:top-6 lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          {showCheckin && (
            <Card order="order-2" boundaryKey={`checkin:${slug}`}>
              <CheckinForm slug={slug} />
            </Card>
          )}
          <Card order="order-3" boundaryKey={`announcements:${slug}`}>
            <AnnouncementFeed slug={slug} timeZone={timeZone} />
          </Card>
          <Card order="order-5" boundaryKey={`ask:${slug}`} id="ask">
            <AskBox slug={slug} />
          </Card>
          <Card order="order-6" boundaryKey={`calendar:${slug}`} id="calendar">
            <CalendarLink slug={slug} />
          </Card>
        </div>
      </div>
    </section>
  )
}

function Card({ order, boundaryKey, id, children }: { order: string; boundaryKey: string; id?: string; children: ReactNode }) {
  return (
    <div
      id={id}
      className={`${order} min-w-0 scroll-mt-6 rounded-md border border-line bg-panel p-4 shadow-sm sm:p-5 lg:order-none`}
    >
      <ErrorBoundary key={boundaryKey}>{children}</ErrorBoundary>
    </div>
  )
}
