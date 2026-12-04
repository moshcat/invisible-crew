import { useQuery, useQueryClient } from '@tanstack/react-query'
import { t } from '../../i18n/index.ts'
import {
  mergeAnnouncements,
  notifiedAnnouncementsKey,
  addNotifiedIds,
  showAnnouncementNotifications,
  type AnnouncementFeedState,
} from '../model/announcements.ts'
import { getAnnouncements } from '../api/contractApi.ts'
import type { Locale } from '../api/contractTypes.ts'
import { useApiContext } from '../crew/crewContext.ts'

/** Poll interval of `GET /events/{slug}/announcements` (Requirement 6.2, docs/api.md). */
export const ANNOUNCEMENTS_POLL_INTERVAL_MS = 30_000

/**
 * `limit` sent on polls after the first load: the contract maximum, so a burst
 * of new items between two polls is not cut off. The first load uses the
 * contract default (50).
 */
export const ANNOUNCEMENTS_POLL_LIMIT = 200

/**
 * React Query key of the Announcement_Feed. Built from the crew, slug and
 * locale only, never the token. The locale is part of it because the backend
 * renders announcement text in the request locale.
 */
export function announcementsQueryKey(crew: string, slug: string, locale: Locale) {
  return [crew, 'events', slug, 'announcements', locale] as const
}

/**
 * Loads `GET /events/{slug}/announcements` and polls it every 30 seconds with
 * `since` set to the newest `sent_at` already shown (Requirements 6.1, 6.2).
 * The query data is the accumulated feed; a failed poll keeps the last one.
 * New ids from a poll after the first load raise a browser Notification when
 * the permission is `granted` (Requirements 6.6, 6.7).
 */
export function useAnnouncements(slug: string) {
  const ctx = useApiContext()
  const queryClient = useQueryClient()
  const storeKey = notifiedAnnouncementsKey(ctx.crew, slug)

  return useQuery({
    queryKey: announcementsQueryKey(ctx.crew, slug, ctx.locale),
    queryFn: async ({ signal, queryKey }) => {
      const prev = queryClient.getQueryData<AnnouncementFeedState>(queryKey) ?? null
      const response = await getAnnouncements(
        { ...ctx, signal },
        slug,
        prev?.since ? { since: prev.since, limit: ANNOUNCEMENTS_POLL_LIMIT } : {},
      )
      const result = mergeAnnouncements(prev, response.announcements)
      if (prev === null) {
        // Already on screen at first load: these never notify, now or after a reload (Requirement 6.7).
        addNotifiedIds(
          storeKey,
          result.added.map((announcement) => announcement.id),
        )
      } else {
        showAnnouncementNotifications(storeKey, result.notify, t('announcements.notification_title'))
      }
      return result.state
    },
    refetchInterval: ANNOUNCEMENTS_POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
  })
}
