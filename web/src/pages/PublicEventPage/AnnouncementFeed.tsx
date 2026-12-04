import { useState } from 'react'
import ErrorState from '../../components/ErrorState.tsx'
import Icon from '../../components/Icon.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { formatDate, t, useLocale } from '../../i18n/index.ts'
import {
  notificationStatus,
  requestNotificationPermission,
  type NotificationStatus,
} from '../../lib/model/announcements.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import type { Announcement } from '../../lib/api/contractTypes.ts'
import { useAnnouncements } from '../../lib/hooks/useAnnouncements.ts'

// Same output as `formatDateTime`, but the timezone may still be unknown.
const SENT_AT_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

type AnnouncementFeedProps = {
  slug: string
  /** Event timezone for `sent_at`. Falls back to the browser's timezone until it is known. */
  timeZone?: string
}

/**
 * Announcement_Feed of the Public_Event_Page: reminders and notices, newest
 * first, polled every 30 seconds (Requirement 6). Announcement text is shown
 * as plain text.
 */
export default function AnnouncementFeed({ slug, timeZone }: AnnouncementFeedProps) {
  useLocale()
  const query = useAnnouncements(slug)
  const data = query.data

  return (
    <section aria-labelledby="announcements-heading" className="flex min-w-0 flex-col gap-4">
      <h2 id="announcements-heading" className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="megaphone" className="size-5 text-link" />
        {t('announcements.title')}
      </h2>
      <NotificationControl />
      {data === undefined ? (
        query.isError ? (
          <FeedError error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState />
        )
      ) : (
        <>
          {query.isRefetchError && (
            <p
              role="status"
              className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
            >
              {t('announcements.stale')}
            </p>
          )}
          {data.items.length === 0 ? (
            <p className="rounded-md border border-dashed border-line-strong bg-code p-4 text-sm text-fg-secondary">
              {t('announcements.empty')}
            </p>
          ) : (
            <ol className="flex flex-col divide-y divide-line overflow-hidden rounded-md border border-line bg-code">
              {data.items.map((announcement) => (
                <AnnouncementItem key={announcement.id} announcement={announcement} timeZone={timeZone} />
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  )
}

function FeedError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  // `not_found` (unknown slug or a draft program) does not change on retry.
  if (isApiError(error) && error.code === 'not_found') return <ErrorState code="not_found" />
  return <ErrorState error={error} onRetry={onRetry} />
}

function AnnouncementItem({ announcement, timeZone }: { announcement: Announcement; timeZone?: string }) {
  return (
    <li
      data-announcement-id={announcement.id}
      className="flex min-w-0 flex-col gap-1 px-4 py-3 text-fg first:border-l-2 first:border-l-accent"
    >
      {/* Plain text only: React escapes it, and line breaks from the template are kept. */}
      <p className="text-sm break-words whitespace-pre-line text-fg">{announcement.text}</p>
      <p className="font-mono text-xs text-fg-muted">
        <span className="sr-only">{t('announcements.sent_at')} </span>
        <time dateTime={announcement.sent_at}>
          {formatDate(announcement.sent_at, timeZone, undefined, SENT_AT_FORMAT)}
        </time>
      </p>
    </li>
  )
}

/**
 * Permission button and hints for browser Notifications (Requirements 6.5, 6.8).
 * The permission is requested only when the user taps the button.
 */
function NotificationControl() {
  const [status, setStatus] = useState<NotificationStatus>(notificationStatus)
  const [requesting, setRequesting] = useState(false)

  if (status === 'unsupported') return null

  if (status === 'granted') {
    return <p className="text-sm text-fg-secondary">{t('announcements.notify_on')}</p>
  }

  if (status === 'denied') {
    return (
      <p className="rounded-md border border-line bg-card px-3 py-2 text-sm text-fg">
        {t('announcements.notify_denied')}
      </p>
    )
  }

  const onClick = () => {
    setRequesting(true)
    void requestNotificationPermission().then((next) => {
      setStatus(next)
      setRequesting(false)
    })
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-code p-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-center gap-2 text-sm text-fg-secondary">
        <Icon name="bell" className="text-link" />
        {t('announcements.notify_prompt')}
      </p>
      <button
        type="button"
        onClick={onClick}
        disabled={requesting}
        className="min-h-11 min-w-11 shrink-0 self-start rounded-md border border-line-strong px-4 text-sm font-medium text-fg hover:border-accent hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:opacity-60 sm:self-auto"
      >
        {t('announcements.notify_button')}
      </button>
    </div>
  )
}
