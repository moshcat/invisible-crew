import Icon from '../../components/Icon.tsx'
import { formatDate, formatTime, t, useLocale, type MessageKey } from '../../i18n/index.ts'
import type { TodayResponse, TodaySession, TodayStatus } from '../../lib/api/contractTypes.ts'

const STATUS_LABEL: Record<TodayStatus, MessageKey> = {
  none: 'dashboard.status.none',
  upcoming: 'dashboard.status.upcoming',
  live: 'dashboard.status.live',
  ended: 'dashboard.status.ended',
}

const STATUS_PILL: Record<TodayStatus, string> = {
  none: 'border-line bg-sunken text-fg-secondary',
  upcoming: 'border-info/40 bg-info/10 text-info',
  live: 'border-accent/50 bg-accent/15 text-link',
  ended: 'border-line bg-sunken text-fg-secondary',
}

/**
 * Header of the Public_Event_Page: event title, date and status, the session
 * running now and the next one. Reads the Timeline_View's `today` data, so it
 * sends no request of its own; renders nothing until that data has loaded.
 */
type EventHeroProps = {
  today: TodayResponse | undefined
  /** On phones, shrink to the title line (the active tab is not the schedule). */
  compact?: boolean
}

export default function EventHero({ today, compact = false }: EventHeroProps) {
  useLocale()
  if (today === undefined) return null

  const live = today.sessions.find((session) => session.state === 'live')
  const next = today.sessions.find((session) => session.state === 'upcoming')
  const showSessions = today.status === 'live' || today.status === 'upcoming'

  return (
    <header
      className={`flex min-w-0 flex-col rounded-lg border border-line bg-raised shadow-sm lg:gap-5 lg:p-8 ${
        compact ? 'gap-2 p-4' : 'gap-4 p-4 sm:p-6'
      }`}
    >
      <div className="flex min-w-0 flex-col gap-2 sm:gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium ${STATUS_PILL[today.status]}`}
          >
            {today.status === 'live' && <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />}
            {t(STATUS_LABEL[today.status])}
          </span>
          <time dateTime={today.date}>{formatDate(today.date)}</time>
          {today.delay !== null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 font-medium text-warning">
              <Icon name="warning" className="size-3.5" />
              {t('dashboard.delay_badge', { minutes: today.delay.minutes })}
            </span>
          )}
        </div>
        <p
          className={`font-display font-semibold tracking-tight break-words text-fg lg:text-4xl ${
            compact ? 'text-lg' : 'text-2xl sm:text-3xl'
          }`}
        >
          {today.title}
        </p>
      </div>

      {showSessions && (
        <div className={`grid-cols-2 gap-2 sm:gap-3 ${compact ? 'hidden lg:grid' : 'grid'}`}>
          <SessionTile
            labelKey="public_page.now"
            emptyKey="public_page.nothing_now"
            session={live}
            timeZone={today.timezone}
            highlight
          />
          <SessionTile labelKey="public_page.next" emptyKey="public_page.nothing_next" session={next} timeZone={today.timezone} />
        </div>
      )}

      {/* Phones reach these through the bottom tab bar. */}
      <div className="hidden flex-wrap gap-3 lg:flex">
        <a
          href="#ask"
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-accent px-5 font-display text-base font-medium text-on-accent no-underline hover:bg-accent-hover hover:text-on-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page"
        >
          <Icon name="question" />
          {t('public_page.ask_cta')}
        </a>
        <a
          href="#calendar"
          className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line-strong px-5 font-display text-base font-medium text-fg no-underline hover:bg-sunken hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Icon name="calendar" />
          {t('public_page.calendar_cta')}
        </a>
      </div>
    </header>
  )
}

function SessionTile({
  labelKey,
  emptyKey,
  session,
  timeZone,
  highlight = false,
}: {
  labelKey: MessageKey
  emptyKey: MessageKey
  session: TodaySession | undefined
  timeZone: string
  highlight?: boolean
}) {
  return (
    <div
      className={`flex min-w-0 flex-col gap-1 rounded-md border p-3 sm:p-4 ${
        highlight && session !== undefined ? 'border-accent/50 bg-accent/10' : 'border-line bg-code'
      }`}
    >
      <p className="text-xs font-medium tracking-wide text-fg-muted uppercase">{t(labelKey)}</p>
      {session === undefined ? (
        <p className="text-sm text-fg-secondary">{t(emptyKey)}</p>
      ) : (
        <>
          <p
            className={`line-clamp-2 text-sm font-medium break-words sm:text-base ${highlight ? 'text-link' : 'text-fg'}`}
          >
            {session.title}
          </p>
          <p className="font-mono text-xs text-fg-secondary sm:text-sm">
            {formatTime(session.start, timeZone)}–{formatTime(session.end, timeZone)}
          </p>
          {session.location !== '' && (
            <p className="hidden items-center gap-1 text-sm break-words text-fg-muted sm:flex">
              <Icon name="pin" className="size-3.5" />
              {session.location}
            </p>
          )}
        </>
      )}
    </div>
  )
}
