import { useQuery } from '@tanstack/react-query'
import { getRoster, getSeries } from '../api/contractApi.ts'
import { useApiContext } from '../crew/crewContext.ts'
import type { CrewConfig, Occurrence, Series } from '../api/contractTypes.ts'

/** React Query key of `GET /series/{slug}`. Built from the crew and slug only, never the token. */
export function seriesQueryKey(crew: string, slug: string) {
  return [crew, 'series', slug] as const
}

/** React Query key of `GET /series/{slug}/roster`. Built from the crew and slug only, never the token. */
export function rosterQueryKey(crew: string, slug: string) {
  return [crew, 'series', slug, 'roster'] as const
}

/**
 * True when the crew lists the `roster` plugin and enables the `roster` role
 * (Requirement 8.4). Only then is `GET /series/{slug}/roster` loaded.
 */
export function isRosterEnabled(config: Pick<CrewConfig, 'plugins' | 'roles'>): boolean {
  return config.plugins.some((plugin) => plugin.id === 'roster') && config.roles.includes('roster')
}

/** Loads `GET /series/{slug}` with the default date window (Requirement 8.1). */
export function useSeries(slug: string, enabled = true) {
  const ctx = useApiContext()
  return useQuery({
    queryKey: seriesQueryKey(ctx.crew, slug),
    queryFn: ({ signal }) => getSeries({ ...ctx, signal }, slug),
    enabled,
  })
}

/** Loads `GET /series/{slug}/roster` with the default date window (Requirement 8.4). */
export function useRoster(slug: string, enabled = true) {
  const ctx = useApiContext()
  return useQuery({
    queryKey: rosterQueryKey(ctx.crew, slug),
    queryFn: ({ signal }) => getRoster({ ...ctx, signal }, slug),
    enabled,
  })
}

/** One row of the occurrences list: a held occurrence or a skipped date. */
export type SeriesRow =
  | { type: 'occurrence'; date: string; occurrence: Occurrence }
  | { type: 'skipped'; date: string }

/** Today's date (`YYYY-MM-DD`) in `timeZone`, or `null` when the zone is unknown. */
export function todayIn(timeZone: string, now: Date = new Date()): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const get = (type: string) => parts.find((p) => p.type === type)?.value
    const y = get('year')
    const m = get('month')
    const d = get('day')
    return y && m && d ? `${y}-${m}-${d}` : null
  } catch {
    return null
  }
}

/**
 * Builds the list rows: every occurrence of the window plus one row per
 * `skip` exception that is not in the past (Requirements 8.1, 8.3), sorted by date.
 * `move` exceptions are already shown through `moved_from` (Requirement 8.2).
 */
export function buildSeriesRows(series: Pick<Series, 'occurrences' | 'exceptions'>, today: string | null): SeriesRow[] {
  const occurrenceDates = new Set(series.occurrences.map((o) => o.date))
  const rows: SeriesRow[] = series.occurrences.map((occurrence) => ({
    type: 'occurrence',
    date: occurrence.date,
    occurrence,
  }))
  for (const exception of series.exceptions) {
    if (exception.action !== 'skip') continue
    if (occurrenceDates.has(exception.date)) continue
    if (today !== null && exception.date < today) continue
    rows.push({ type: 'skipped', date: exception.date })
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}
