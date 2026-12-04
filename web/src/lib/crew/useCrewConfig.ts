import { useQuery } from '@tanstack/react-query'
import { useLocale } from '../../i18n/index.ts'
import { getCrewConfig } from '../api/contractApi.ts'

/** React Query key of `GET /crew`. Built from the crew name only, never the token. */
export function crewConfigQueryKey(crew: string) {
  return [crew, 'crew'] as const
}

/**
 * Loads `GET /crew` from the crew's base URL (Requirement 1.6). The caller has
 * already resolved `baseUrl` from the Crew_Registry, so an unknown crew never
 * reaches this hook.
 */
export function useCrewConfig(crew: string, baseUrl: string) {
  const { locale } = useLocale()
  return useQuery({
    queryKey: crewConfigQueryKey(crew),
    queryFn: ({ signal }) => getCrewConfig({ crew, baseUrl, locale, signal }),
    staleTime: 5 * 60_000,
  })
}
