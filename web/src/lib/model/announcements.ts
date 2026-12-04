// Client-side state of the Announcement_Feed (Requirement 6).
//
// `mergeAnnouncements` is the pure core: it folds one poll response into the
// feed, keeps each `id` once, orders the list newest first and tracks the
// `since` value for the next poll. The rest of this module wraps the browser
// Notification API and the `notified_announcements` store of the design.

import type { Announcement } from '../api/contractTypes.ts'

/** What the Announcement_Feed has shown so far. */
export type AnnouncementFeedState = {
  /** Shown announcements, newest first, each `id` at most once (Requirements 6.3, 6.9). */
  items: Announcement[]
  /** The newest `sent_at` among `items`, sent as `since` on the next poll, or `null` when none (Requirement 6.2). */
  since: string | null
}

export type AnnouncementMergeResult = {
  state: AnnouncementFeedState
  /** Announcements whose `id` was not shown before, newest first. */
  added: Announcement[]
  /**
   * Announcements to show a browser Notification for: `added`, except on the
   * first successful load, which never notifies (Requirements 6.6, 6.7).
   */
  notify: Announcement[]
}

function sentAtMs(announcement: Announcement): number {
  const ms = Date.parse(announcement.sent_at)
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms
}

/**
 * Folds one `GET /events/{slug}/announcements` response into the feed.
 *
 * Pass `prev = null` for the first successful response. An `id` already in
 * `prev.items`, or repeated inside `incoming`, is dropped, so the feed shows
 * each `id` at most once across any sequence of responses (Requirement 6.9).
 * Pure: `prev` and `incoming` are not changed.
 */
export function mergeAnnouncements(
  prev: AnnouncementFeedState | null,
  incoming: readonly Announcement[],
): AnnouncementMergeResult {
  const previous = prev?.items ?? []
  const seen = new Set(previous.map((announcement) => announcement.id))
  const added: Announcement[] = []
  for (const announcement of incoming) {
    if (seen.has(announcement.id)) continue
    seen.add(announcement.id)
    added.push(announcement)
  }

  // Stable sort: equal `sent_at` keeps new items above older ones.
  const byNewest = (a: Announcement, b: Announcement) => sentAtMs(b) - sentAtMs(a)
  const sortedAdded = [...added].sort(byNewest)
  const items = [...sortedAdded, ...previous].sort(byNewest)

  let since = prev?.since ?? null
  let sinceMs = since === null ? Number.NEGATIVE_INFINITY : Date.parse(since)
  for (const announcement of sortedAdded) {
    const ms = sentAtMs(announcement)
    if (ms > sinceMs) {
      since = announcement.sent_at
      sinceMs = ms
    }
  }

  return {
    state: { items, since },
    added: sortedAdded,
    notify: prev === null ? [] : sortedAdded,
  }
}

// ---------------------------------------------------------------------------
// Notified-id store
// ---------------------------------------------------------------------------

/** Most ids kept in the `notified_announcements` store; the oldest are dropped first. */
export const NOTIFIED_ANNOUNCEMENTS_CAP = 200

/** `localStorage` key of the ids already shown for one event (design, "Client-only local state"). */
export function notifiedAnnouncementsKey(crew: string, slug: string): string {
  return `notified_announcements:${crew}:${slug}`
}

/** Reads the stored ids. Unreadable or malformed storage reads as empty. */
export function readNotifiedIds(key: string): string[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(key)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** Adds `ids` to the store, without duplicates, keeping the newest `NOTIFIED_ANNOUNCEMENTS_CAP`. */
export function addNotifiedIds(key: string, ids: readonly string[]): void {
  if (ids.length === 0) return
  const merged = readNotifiedIds(key).filter((id) => !ids.includes(id))
  merged.push(...new Set(ids))
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(merged.slice(-NOTIFIED_ANNOUNCEMENTS_CAP)))
    }
  } catch {
    // Storage disabled or full: the in-memory feed still de-duplicates this page view.
  }
}

// ---------------------------------------------------------------------------
// Notification API
// ---------------------------------------------------------------------------

/** Notification permission, or `unsupported` when the browser has no Notification API (Requirement 6.8). */
export type NotificationStatus = NotificationPermission | 'unsupported'

export function notificationStatus(): NotificationStatus {
  if (typeof Notification === 'undefined') return 'unsupported'
  const permission = Notification.permission
  return permission === 'granted' || permission === 'denied' ? permission : 'default'
}

/**
 * Asks for the Notification permission. Call it only from a user action
 * (Requirement 6.5). Supports both the promise and the older callback form.
 */
export function requestNotificationPermission(): Promise<NotificationStatus> {
  if (typeof Notification === 'undefined') return Promise.resolve('unsupported')
  return new Promise((resolve) => {
    const done = () => resolve(notificationStatus())
    try {
      const pending = Notification.requestPermission(done)
      if (pending !== undefined) pending.then(done, done)
    } catch {
      done()
    }
  })
}

/**
 * Shows one browser Notification per announcement whose `id` is not in the
 * store yet, then records those ids, so an `id` never notifies twice
 * (Requirements 6.6, 6.9). Does nothing unless the permission is `granted`.
 */
export function showAnnouncementNotifications(
  storeKey: string,
  announcements: readonly Announcement[],
  title: string,
): void {
  if (announcements.length === 0 || notificationStatus() !== 'granted') return
  const already = new Set(readNotifiedIds(storeKey))
  const fresh = announcements.filter((announcement) => !already.has(announcement.id))
  if (fresh.length === 0) return
  addNotifiedIds(
    storeKey,
    fresh.map((announcement) => announcement.id),
  )
  // Oldest first, so the newest notification ends up on top.
  for (const announcement of [...fresh].reverse()) {
    try {
      new Notification(title, { body: announcement.text, tag: announcement.id })
    } catch {
      // Some browsers (e.g. Chrome on Android) only allow notifications from a service worker.
    }
  }
}
