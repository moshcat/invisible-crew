import { useState } from 'react'
import ErrorState from '../../components/ErrorState.tsx'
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
      <h2 id="announcements-heading" className="text-xl font-semibold">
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
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              {t('announcements.stale')}
            </p>
          )}
          {data.items.length === 0 ? (
            <p className="rounded-md border border-gray-200 bg-gray-50 p-4 text-base text-gray-700">
              {t('announcements.empty')}
            </p>
          ) : (
            <ol className="flex flex-col gap-3">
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
      className="flex min-w-0 flex-col gap-1 rounded-md border border-gray-200 bg-white p-3 text-gray-900"
    >
      {/* Plain text only: React escapes it, and line breaks from the template are kept. */}
      <p className="text-base break-words whitespace-pre-line">{announcement.text}</p>
      <p className="text-sm text-gray-600">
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
    return <p className="text-sm text-gray-700">{t('announcements.notify_on')}</p>
  }

  if (status === 'denied') {
    return (
      <p className="rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-800">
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
    <div className="flex flex-col gap-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-blue-950">
      <p className="text-sm">{t('announcements.notify_prompt')}</p>
      <button
        type="button"
        onClick={onClick}
        disabled={requesting}
        className="min-h-11 min-w-11 self-start rounded-md border border-blue-700 bg-white px-4 text-base font-medium text-blue-800 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-60"
      >
        {t('announcements.notify_button')}
      </button>
    </div>
  )
}
