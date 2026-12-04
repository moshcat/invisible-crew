import { useQuery } from '@tanstack/react-query'
import { getToday } from '../api/contractApi.ts'
import { useApiContext } from '../crew/crewContext.ts'

/** Poll interval of `GET /events/{slug}/today` (Requirement 5.2, docs/api.md). */
export const TODAY_POLL_INTERVAL_MS = 30_000

/** React Query key of `GET /events/{slug}/today`. Built from the crew and slug only, never the token. */
export function todayQueryKey(crew: string, slug: string) {
  return [crew, 'events', slug, 'today'] as const
}

/**
 * Loads `GET /events/{slug}/today` for the current route's crew and polls it
 * every 30 seconds while the page is open (Requirements 5.1, 5.2). React Query
 * keeps the last successful data when a later poll fails (Requirement 5.8).
 */
export function useToday(slug: string) {
  const ctx = useApiContext()
  return useQuery({
    queryKey: todayQueryKey(ctx.crew, slug),
    queryFn: ({ signal }) => getToday({ ...ctx, signal }, slug),
    refetchInterval: TODAY_POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
  })
}
