import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type ComponentType, type RefObject } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import kiroLogo from '../../asset/kirologo.png'
import ErrorBoundary from '../../components/ErrorBoundary.tsx'
import ErrorState from '../../components/ErrorState.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { formatTime, t, useLocale, type MessageKey } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { getEventQuestions } from '../../lib/api/contractApi.ts'
import type { TodayResponse, TodaySession } from '../../lib/api/contractTypes.ts'
import { organizerMeta } from '../../lib/auth/organizerAuth.ts'
import { useApiContext, useCrew, useCrewRegistry } from '../../lib/crew/crewContext.ts'
import { listCrewNames } from '../../lib/crew/crewRegistry.ts'
import { useToday } from '../../lib/hooks/useToday.ts'
import PromosPanel from '../../plugins/PromosPanel.tsx'
import { renderPlugins } from '../../plugins/registry.tsx'
import CheckinPanel from './CheckinPanel.tsx'
import DashboardIcon from '../../components/Icon.tsx'
import DelayPanel from './DelayPanel.tsx'
import {
  activeItem,
  isDelayItem,
  isQuestionsItem,
  matchesQuery,
  navItemsFor,
  PANEL_PARAM,
  shiftedFrom,
  STATUS_LABEL,
  type NavItem,
} from './dashboardNav.ts'
import ProgramPanel from './ProgramPanel.tsx'
import QuestionInbox, { INBOX_POLL_INTERVAL_MS, pendingQuestionsQueryKey } from './QuestionInbox.tsx'
import RecapPanel from './RecapPanel.tsx'
import SeriesPanel from './SeriesPanel.tsx'
import type { OrganizerSectionId } from './organizerSections.ts'
import TokenGate from './TokenGate.tsx'

/** Props every Organizer section receives. Never includes the token. */
export type OrganizerSectionProps = {
  /** Event or series slug from the route. */
  slug: string
}

/** Panel of each section. A section without a component renders nothing. */
const SECTION_COMPONENTS: Partial<Record<OrganizerSectionId, ComponentType<OrganizerSectionProps>>> = {
  // `delay` is rendered by the `molor` plugin slot when listed; see organizerSections.ts.
  delay: DelayPanel,
  questions: QuestionInbox,
  series: SeriesPanel,
  program: ProgramPanel,
  checkin: CheckinPanel,
  recap: RecapPanel,
  promos: PromosPanel,
}

/**
 * Organizer_Dashboard at `/:crew/o/:slug`, behind the `TokenGate` (Requirement 9).
 * Sections come from the Crew_Config's roles and kind (`organizerSections.ts`)
 * and plugins from the Plugin_Registry; one is shown at a time, picked in the
 * sidebar and kept in the `panel` URL parameter.
 */
export default function OrganizerDashboard() {
  const { slug = '' } = useParams()
  const { crew } = useCrew()
  return (
    <TokenGate crew={crew} slug={slug}>
      <DashboardApp slug={slug} />
    </TokenGate>
  )
}

/** Pending question count for the bell. Shares the Question_Inbox's cache entry and poll. */
function usePendingCount(slug: string, enabled: boolean) {
  const ctx = useApiContext()
  return useQuery({
    queryKey: pendingQuestionsQueryKey(ctx.crew, slug),
    queryFn: ({ signal }) => getEventQuestions({ ...ctx, signal }, slug, { status: 'pending' }),
    refetchInterval: INBOX_POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
    meta: organizerMeta(ctx.crew),
    enabled,
    select: (data) => data.questions.length,
  })
}

function DashboardApp({ slug }: { slug: string }) {
  useLocale()
  const { crew, config } = useCrew()
  const items = navItemsFor(config)
  const [params, setParams] = useSearchParams()

  const [query, setQuery] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [todayOpen, setTodayOpen] = useState(true)
  const searchRef = useRef<HTMLInputElement>(null)
  const sidebarId = useId()

  const today = useToday(slug)
  // `not_found` on the public timeline: no series or confirmed program has this slug yet.
  const notCreated = today.data === undefined && isApiError(today.error) && today.error.code === 'not_found'
  const createItem = items.find((item) => item.kind === 'section' && (item.section === 'series' || item.section === 'program'))
  const requested = params.get(PANEL_PARAM) ?? (notCreated && createItem !== undefined ? createItem.key : null)
  const active = activeItem(items, requested)
  const hasQuestions = items.some(isQuestionsItem)
  const pending = usePendingCount(slug, hasQuestions && !notCreated)
  const pendingCount = pending.data ?? 0
  const delay = today.data?.delay ?? null

  // Ctrl+K / ⌘K focuses the search box.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function select(key: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set(PANEL_PARAM, key)
        return next
      },
      { replace: true },
    )
    setMenuOpen(false)
  }

  const visibleItems = items.filter((item) => matchesQuery(t(item.labelKey), query))
  const questionsItem = items.find(isQuestionsItem)

  return (
    <section
      data-page="organizer-dashboard"
      data-slug={slug}
      data-kind={config.kind}
      aria-labelledby="organizer-dashboard-heading"
      className="flex flex-col gap-3 lg:rounded-[28px] lg:border lg:border-line lg:bg-raised lg:p-3 lg:shadow-sm"
    >
      <h2 id="organizer-dashboard-heading" className="sr-only">
        {t('organizer.heading')}
      </h2>

      <TopBar
        crew={crew}
        query={query}
        onQuery={setQuery}
        searchRef={searchRef}
        menuOpen={menuOpen}
        onMenu={() => setMenuOpen((open) => !open)}
        sidebarId={sidebarId}
        pendingCount={hasQuestions ? pendingCount : null}
        onBell={questionsItem !== undefined ? () => select(questionsItem.key) : undefined}
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <Sidebar
          id={sidebarId}
          crew={crew}
          crewName={config.displayName}
          slug={slug}
          items={visibleItems}
          activeKey={active?.key ?? null}
          query={query}
          onSelect={select}
          open={menuOpen}
          collapsed={collapsed}
          onCollapse={() => setCollapsed((value) => !value)}
          delayMinutes={delay?.minutes ?? null}
          pendingCount={pendingCount}
        />

        {todayOpen && <TodayColumn today={today} query={query} />}

        <div className="flex min-w-0 flex-1 flex-col gap-3 lg:px-2 lg:py-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex min-w-0 flex-wrap items-center gap-2 font-display text-base font-semibold">
              {active !== undefined && <DashboardIcon name={active.icon} />}
              <span className="break-words">{active !== undefined ? t(active.labelKey) : t('organizer.heading')}</span>
              {active !== undefined && isDelayItem(active) && delay !== null && (
                <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 font-sans text-xs font-medium text-warning">
                  {t('dashboard.delay_badge', { minutes: delay.minutes })}
                </span>
              )}
            </h3>
            <button
              type="button"
              onClick={() => setTodayOpen((open) => !open)}
              aria-pressed={todayOpen}
              aria-label={t(todayOpen ? 'dashboard.today_hide' : 'dashboard.today_show')}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-fg-muted hover:bg-sunken hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <DashboardIcon name="panel" className="size-5" />
            </button>
          </div>
          {notCreated && (
            <div role="status" className="flex flex-col gap-3 rounded-md border border-info/40 bg-info/10 p-4">
              <p className="font-display text-base font-semibold text-fg">{t('dashboard.not_created_title', { slug })}</p>
              <p className="text-sm text-fg-secondary">
                {createItem !== undefined
                  ? t('dashboard.not_created_body', { panel: t(createItem.labelKey) })
                  : t('dashboard.not_created_body_none')}
              </p>
              {createItem !== undefined && active?.key !== createItem.key && (
                <button
                  type="button"
                  onClick={() => select(createItem.key)}
                  className="inline-flex min-h-11 items-center self-start rounded-md bg-accent px-5 text-sm font-medium text-on-accent hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page"
                >
                  {t('dashboard.not_created_cta')}
                </button>
              )}
            </div>
          )}
          {active !== undefined && <ActivePanel key={active.key} item={active} slug={slug} />}
        </div>
      </div>
    </section>
  )
}

function ActivePanel({ item, slug }: { item: NavItem; slug: string }) {
  if (item.kind === 'plugin') return <>{renderPlugins([item.plugin], { slug })}</>
  const Section = SECTION_COMPONENTS[item.section]
  return (
    <div
      id={`section-${item.section}`}
      data-section={item.section}
      className="rounded-md border border-line bg-panel p-4 shadow-sm lg:p-5"
    >
      <ErrorBoundary>{Section !== undefined ? <Section slug={slug} /> : null}</ErrorBoundary>
    </div>
  )
}

const ICON_BUTTON =
  'relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-fg-muted hover:bg-sunken hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus'

type TopBarProps = {
  crew: string
  query: string
  onQuery: (value: string) => void
  searchRef: RefObject<HTMLInputElement | null>
  menuOpen: boolean
  onMenu: () => void
  sidebarId: string
  /** `null` hides the bell (the crew has no Question_Inbox). */
  pendingCount: number | null
  onBell?: () => void
}

function TopBar({ crew, query, onQuery, searchRef, menuOpen, onMenu, sidebarId, pendingCount, onBell }: TopBarProps) {
  const names = listCrewNames(useCrewRegistry())
  const others = names.filter((name) => name !== crew)
  const shown = others.slice(0, 1)
  const more = others.slice(1)
  const searchId = useId()

  return (
    <div className="flex items-center gap-2 rounded-md border border-line bg-code p-2 lg:border-0 lg:bg-transparent lg:p-0">
      <button
        type="button"
        onClick={onMenu}
        aria-expanded={menuOpen}
        aria-controls={sidebarId}
        aria-label={t(menuOpen ? 'dashboard.menu_close' : 'dashboard.menu_open')}
        className={`${ICON_BUTTON} lg:hidden`}
      >
        <DashboardIcon name={menuOpen ? 'close' : 'menu'} className="size-5" />
      </button>

      <nav aria-label={t('dashboard.crews_label')} className="hidden shrink-0 items-center gap-2 md:flex">
        <span
          aria-current="page"
          className="inline-flex min-h-9 items-center gap-2 rounded-sm border border-accent/40 bg-accent/15 px-3 font-mono text-sm text-link"
        >
          <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
          {crew}
        </span>
        {shown.map((name) => (
          <CrewPill key={name} name={name} />
        ))}
        {more.length > 0 && (
          <details className="relative">
            <summary
              aria-label={t('dashboard.more_crews')}
              className={`${ICON_BUTTON} min-h-9 min-w-9 cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
            >
              <DashboardIcon name="chevronDown" />
            </summary>
            <ul className="absolute left-0 z-20 mt-1 flex min-w-48 flex-col gap-1 rounded-md border border-line bg-raised p-2 shadow-lg">
              {more.map((name) => (
                <li key={name}>
                  <CrewPill name={name} block />
                </li>
              ))}
            </ul>
          </details>
        )}
      </nav>

      <div className="relative mx-auto w-full max-w-md min-w-0 flex-1">
        <label htmlFor={searchId} className="sr-only">
          {t('dashboard.search_label')}
        </label>
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-fg-muted">
          <DashboardIcon name="search" />
        </span>
        <input
          ref={searchRef}
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onQuery('')
          }}
          placeholder={t('dashboard.search_placeholder')}
          className="min-h-11 w-full rounded-sm border border-line bg-code pr-14 pl-9 text-sm placeholder:text-fg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        <kbd className="pointer-events-none absolute inset-y-0 right-3 my-auto hidden h-6 items-center rounded-xs border border-line px-1.5 font-mono text-xs text-fg-muted sm:flex">
          {t('dashboard.search_hint')}
        </kbd>
      </div>

      {pendingCount !== null && (
        <button
          type="button"
          onClick={onBell}
          aria-label={
            pendingCount > 0 ? t('dashboard.bell_label', { count: pendingCount }) : t('dashboard.bell_none')
          }
          className={`${ICON_BUTTON} shrink-0`}
        >
          <DashboardIcon name="bell" className="size-5" />
          {pendingCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 flex min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-4 font-semibold text-on-accent"
            >
              {pendingCount}
            </span>
          )}
        </button>
      )}
    </div>
  )
}

function CrewPill({ name, block = false }: { name: string; block?: boolean }) {
  return (
    <Link
      to={`/${encodeURIComponent(name)}`}
      className={`${block ? 'flex w-full' : 'inline-flex'} min-h-9 items-center gap-2 rounded-sm border border-line px-3 font-mono text-sm text-fg-secondary no-underline hover:bg-sunken hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-fg-muted" />
      {name}
    </Link>
  )
}

type SidebarProps = {
  id: string
  crew: string
  crewName: string
  slug: string
  items: readonly NavItem[]
  activeKey: string | null
  query: string
  onSelect: (key: string) => void
  open: boolean
  collapsed: boolean
  onCollapse: () => void
  delayMinutes: number | null
  pendingCount: number
}

function Sidebar({
  id,
  crew,
  crewName,
  slug,
  items,
  activeKey,
  query,
  onSelect,
  open,
  collapsed,
  onCollapse,
  delayMinutes,
  pendingCount,
}: SidebarProps) {
  const hideOnLg = collapsed ? 'lg:sr-only' : ''
  const publicPath = `/${encodeURIComponent(crew)}/e/${encodeURIComponent(slug)}`

  return (
    <aside
      id={id}
      className={`${open ? 'flex' : 'hidden'} shrink-0 flex-col justify-between gap-6 rounded-md border border-line bg-code p-3 shadow-sm lg:sticky lg:top-4 lg:flex lg:h-[calc(100dvh-2rem)] lg:overflow-y-auto ${collapsed ? 'lg:w-[4.5rem]' : 'lg:w-56'}`}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 px-1 font-display text-sm font-bold tracking-wide uppercase">
            <img src={kiroLogo} alt="" aria-hidden="true" className="size-7 shrink-0 rounded-sm object-contain" />
            <span className={hideOnLg}>
              {t('dashboard.wordmark_first')} <span className="text-link">{t('dashboard.wordmark_second')}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onCollapse}
            aria-expanded={!collapsed}
            aria-label={t(collapsed ? 'dashboard.expand' : 'dashboard.collapse')}
            className={`${ICON_BUTTON} hidden lg:inline-flex`}
          >
            <DashboardIcon name={collapsed ? 'expand' : 'collapse'} />
          </button>
        </div>

        <nav aria-label={t('organizer.nav_label')}>
          {items.length === 0 ? (
            <p className="px-2 text-sm text-fg-muted">{t('dashboard.no_results', { query: query.trim() })}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {items.map((item) => {
                const current = item.key === activeKey
                let badge: string | null = null
                let badgeClass = 'bg-accent text-on-accent'
                if (isDelayItem(item) && delayMinutes !== null) {
                  badge = `+${delayMinutes}`
                  badgeClass = 'border border-warning/40 bg-warning/10 text-warning'
                } else if (isQuestionsItem(item) && pendingCount > 0) {
                  badge = String(pendingCount)
                }
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => onSelect(item.key)}
                      aria-current={current ? 'true' : undefined}
                      title={collapsed ? t(item.labelKey) : undefined}
                      className={`flex min-h-11 w-full items-center gap-3 rounded-sm px-2 text-left font-sans text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-focus lg:min-h-9 ${
                        current ? 'bg-sunken text-link' : 'text-fg-secondary hover:bg-sunken hover:text-fg'
                      }`}
                    >
                      <DashboardIcon name={item.icon} />
                      <span className={`min-w-0 flex-1 truncate ${hideOnLg}`}>{t(item.labelKey)}</span>
                      {badge !== null && (
                        <span
                          className={`rounded-full px-1.5 text-xs leading-5 font-semibold ${badgeClass} ${collapsed ? 'lg:hidden' : ''}`}
                        >
                          {badge}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </nav>

        <div className="flex flex-col gap-1">
          <p className={`px-2 text-xs text-fg-muted ${hideOnLg}`}>{t('dashboard.group_event')}</p>
          <Link
            to={publicPath}
            title={collapsed ? t('dashboard.public_page') : undefined}
            className="flex min-h-11 items-center gap-3 rounded-sm px-2 font-sans text-sm text-fg-secondary no-underline hover:bg-sunken hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus lg:min-h-9"
          >
            <DashboardIcon name="external" />
            <span className={`min-w-0 flex-1 truncate ${hideOnLg}`}>{t('dashboard.public_page')}</span>
          </Link>
        </div>
      </div>

      <div className={`flex flex-col gap-0.5 border-t border-line px-1 pt-3 text-sm ${hideOnLg}`}>
        <span className="flex items-center gap-2 font-medium break-words text-fg">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
          {crewName}
        </span>
        <span className="font-mono text-xs break-all text-fg-muted">{slug}</span>
      </div>
    </aside>
  )
}

const ROW_LABEL: Record<'done' | 'live' | 'next' | 'later', MessageKey> = {
  done: 'dashboard.session.done',
  live: 'dashboard.session.live',
  next: 'dashboard.session.next',
  later: 'dashboard.session.later',
}

function TodayColumn({ today, query }: { today: ReturnType<typeof useToday>; query: string }) {
  const headingId = useId()
  let body
  if (today.isPending) {
    body = <LoadingState />
  } else if (today.data === undefined && isApiError(today.error) && today.error.code === 'not_found') {
    // Retrying cannot help until the event is created.
    body = <p className="px-1 text-sm text-fg-muted">{t('dashboard.today_not_found')}</p>
  } else if (today.isError && today.data === undefined) {
    body = <ErrorState error={today.error} onRetry={() => void today.refetch()} />
  } else {
    const data = today.data
    const sessions = data.sessions.filter((session) => matchesQuery(`${session.title} ${session.location}`, query))
    body = (
      <div className="flex flex-col gap-2">
        <p className="px-1 text-xs text-fg-muted">
          <span className="break-words">{data.title}</span> · {t(STATUS_LABEL[data.status])}
        </p>
        {sessions.length === 0 ? (
          <p className="px-1 text-sm text-fg-secondary">
            {data.sessions.length === 0
              ? t('dashboard.today_empty')
              : t('dashboard.no_results', { query: query.trim() })}
          </p>
        ) : (
          <SessionList sessions={sessions} data={data} />
        )}
        {today.isError && <p className="px-1 text-xs text-warning">{t('timeline.stale')}</p>}
      </div>
    )
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex shrink-0 flex-col gap-3 rounded-md border border-line bg-code p-3 shadow-sm lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:w-64 lg:overflow-y-auto"
    >
      <h3 id={headingId} className="flex items-center gap-2 px-1 font-display text-sm font-semibold">
        <DashboardIcon name="calendar" />
        {t('dashboard.today')}
      </h3>
      {body}
    </section>
  )
}

function SessionList({ sessions, data }: { sessions: TodaySession[]; data: TodayResponse }) {
  // "next" is the first upcoming session of the whole day, not of the filtered list.
  const nextId = data.sessions.find((session) => session.state === 'upcoming')?.id
  return (
    <ol className="flex flex-col divide-y divide-line">
      {sessions.map((session) => {
        const label =
          session.state === 'upcoming' ? (session.id === nextId ? 'next' : 'later') : session.state
        const was = shiftedFrom(session, data.delay)
        const live = session.state === 'live'
        return (
          <li
            key={session.id}
            data-session-id={session.id}
            className={`flex flex-col gap-0.5 rounded-sm px-2 py-2 ${live ? 'bg-sunken' : ''}`}
          >
            <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
              <span>{t(ROW_LABEL[label])}</span>
              <span className="font-mono">
                {was !== null && <s className="mr-1 text-fg-muted/70">{formatTime(was, data.timezone)}</s>}
                <time dateTime={session.start} className={was !== null ? 'text-fg' : undefined}>
                  {formatTime(session.start, data.timezone)}
                </time>
              </span>
            </div>
            <p className={`text-sm font-medium break-words ${live ? 'text-link' : 'text-fg'}`}>{session.title}</p>
            {was !== null && data.delay !== null && (
              <p className="flex items-center gap-1 text-xs text-warning">
                <DashboardIcon name="warning" className="size-3.5" />
                {t('dashboard.session.moved', { minutes: data.delay.minutes })}
              </p>
            )}
          </li>
        )
      })}
    </ol>
  )
}
