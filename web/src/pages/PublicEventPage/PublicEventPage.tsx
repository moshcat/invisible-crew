import type { ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import ErrorBoundary from '../../components/ErrorBoundary.tsx'
import Icon, { type DashboardIconName } from '../../components/Icon.tsx'
import { t, useLocale, type MessageKey } from '../../i18n/index.ts'
import { useCrew } from '../../lib/crew/crewContext.ts'
import { isFeatureEnabled } from '../../lib/features.ts'
import { useToday } from '../../lib/hooks/useToday.ts'
import AnnouncementFeed from './AnnouncementFeed.tsx'
import AskBox from './AskBox.tsx'
import CalendarLink from './CalendarLink.tsx'
import CheckinForm from './CheckinForm.tsx'
import EventHero from './EventHero.tsx'
import SeriesOccurrences from './SeriesOccurrences.tsx'
import TimelineView from './TimelineView.tsx'

type TabId = 'schedule' | 'news' | 'ask' | 'checkin'

/** URL search parameter holding the active phone tab. */
const TAB_PARAM = 'tab'

const TABS: Record<TabId, { labelKey: MessageKey; icon: DashboardIconName }> = {
  schedule: { labelKey: 'public_page.tab_schedule', icon: 'clock' },
  news: { labelKey: 'public_page.tab_news', icon: 'megaphone' },
  ask: { labelKey: 'public_page.tab_ask', icon: 'question' },
  checkin: { labelKey: 'public_page.tab_checkin', icon: 'ticket' },
}

/**
 * Public_Event_Page at `/:crew/e/:slug`.
 *
 * Phones (mobile first): an app-style page with one tab on screen at a time
 * and a bottom tab bar, so nothing piles up in one long scroll. From `lg:`
 * the schedule sits on the left and the attendee actions on the right, and
 * the tab bar is gone. Every section stays mounted on every width, so polls
 * and notifications keep running whichever tab is open.
 *
 * Every section has its own ErrorBoundary. `SeriesOccurrences` mounts only for
 * `kind: 'series'`, so a program crew never calls `/series` (Requirements 1.9, 8.1, 8.6).
 */
export default function PublicEventPage() {
  useLocale()
  const { slug = '' } = useParams()
  const { config } = useCrew()
  // Shares the Timeline_View's query (same key), so this sends no extra request.
  const today = useToday(slug)
  const timeZone = today.data?.timezone
  const isSeries = config.kind === 'series'
  // The backend has no check-in endpoint yet; the form waits for `checkin`.
  const showCheckin = config.kind === 'program' && isFeatureEnabled('checkin')

  const tabs: TabId[] = ['schedule', 'news', 'ask', ...(showCheckin ? (['checkin'] as const) : [])]
  const [params, setParams] = useSearchParams()
  const requested = params.get(TAB_PARAM)
  const tab: TabId = tabs.find((id) => id === requested) ?? 'schedule'

  function selectTab(next: TabId) {
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev)
        if (next === 'schedule') out.delete(TAB_PARAM)
        else out.set(TAB_PARAM, next)
        return out
      },
      { replace: true },
    )
    window.scrollTo({ top: 0 })
  }

  /** Phones show only the active tab; `lg:` shows everything. */
  const onTab = (id: TabId) => (tab === id ? 'flex' : 'hidden lg:flex')

  return (
    <section
      data-page="public-event"
      data-slug={slug}
      data-kind={config.kind}
      className="flex min-w-0 flex-col gap-3 pb-24 sm:gap-4 lg:pb-0"
    >
      <ErrorBoundary key={`hero:${slug}`}>
        <EventHero today={today.data} compact={tab !== 'schedule'} />
      </ErrorBoundary>

      <div className="flex min-w-0 flex-col gap-3 sm:gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <div className={`${onTab('schedule')} min-w-0 flex-col gap-3 sm:gap-4`}>
          <Card boundaryKey={`timeline:${slug}`}>
            <TimelineView slug={slug} />
          </Card>
          {isSeries && (
            <Card boundaryKey={`series:${slug}`}>
              <SeriesOccurrences slug={slug} />
            </Card>
          )}
          {/* The calendar link belongs to the schedule on phones. */}
          <Card boundaryKey={`calendar-phone:${slug}`} className="flex lg:hidden">
            <CalendarLink slug={slug} />
          </Card>
        </div>

        <div className="contents lg:sticky lg:top-6 lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          {showCheckin && (
            <Card boundaryKey={`checkin:${slug}`} className={onTab('checkin')}>
              <CheckinForm slug={slug} />
            </Card>
          )}
          <Card boundaryKey={`announcements:${slug}`} className={onTab('news')}>
            <AnnouncementFeed slug={slug} timeZone={timeZone} />
          </Card>
          <Card boundaryKey={`ask:${slug}`} id="ask" className={onTab('ask')}>
            <AskBox slug={slug} />
          </Card>
          <Card boundaryKey={`calendar:${slug}`} id="calendar" className="hidden lg:flex">
            <CalendarLink slug={slug} />
          </Card>
        </div>
      </div>

      <TabBar tabs={tabs} active={tab} onSelect={selectTab} />
    </section>
  )
}

function Card({
  boundaryKey,
  id,
  className = 'flex',
  children,
}: {
  boundaryKey: string
  id?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      id={id}
      className={`${className} min-w-0 scroll-mt-6 flex-col rounded-md border border-line bg-panel p-4 shadow-sm sm:p-5`}
    >
      <ErrorBoundary key={boundaryKey}>{children}</ErrorBoundary>
    </div>
  )
}

/** Bottom tab bar on phones and tablets; hidden from `lg:`. */
function TabBar({ tabs, active, onSelect }: { tabs: TabId[]; active: TabId; onSelect: (id: TabId) => void }) {
  return (
    <nav
      aria-label={t('public_page.tabs_label')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-raised/90 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="mx-auto flex max-w-3xl">
        {tabs.map((id) => {
          const current = id === active
          return (
            <li key={id} className="flex-1">
              <button
                type="button"
                onClick={() => onSelect(id)}
                aria-current={current ? 'page' : undefined}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 font-sans text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset ${
                  current ? 'text-link' : 'text-fg-muted hover:text-fg'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full ${current ? 'bg-accent/15' : ''}`}
                >
                  <Icon name={TABS[id].icon} className="size-5" />
                </span>
                {t(TABS[id].labelKey)}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
