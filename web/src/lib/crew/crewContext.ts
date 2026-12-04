// React contexts for the Crew_Registry and the crew of the current route.
//
// `AppShell` parses `VITE_CREWS` once and provides the map through
// `CrewRegistryContext`, so tests can supply their own map (no module-level
// singleton). `CrewLayout` resolves `:crew` against that map, loads `GET /crew`
// and provides the result through `CurrentCrewContext` to the pages below it.

import { createContext, useContext, useMemo } from 'react'
import { useLocale } from '../../i18n/index.ts'
import type { ApiContext } from '../api/contractApi.ts'
import type { CrewConfig } from '../api/contractTypes.ts'
import type { CrewMap } from './crewRegistry.ts'

export const CrewRegistryContext = createContext<CrewMap | null>(null)

/** The parsed `VITE_CREWS` map. Throws when used outside `CrewRegistryContext`. */
export function useCrewRegistry(): CrewMap {
  const map = useContext(CrewRegistryContext)
  if (map === null) throw new Error('useCrewRegistry must be used inside CrewRegistryContext')
  return map
}

export type CurrentCrew = {
  /** Crew name from the first route segment. */
  crew: string
  /** Base URL that the Crew_Registry holds for `crew` (Requirement 1.4). */
  baseUrl: string
  /** The loaded `GET /crew` response (Requirement 1.6). */
  config: CrewConfig
}

export const CurrentCrewContext = createContext<CurrentCrew | null>(null)

/** The crew of the current route. Throws when used outside a crew route. */
export function useCrew(): CurrentCrew {
  const current = useContext(CurrentCrewContext)
  if (current === null) throw new Error('useCrew must be used inside a crew route')
  return current
}

/**
 * The `ApiContext` for the current route's crew and the active locale, without
 * a `signal`. Add the React Query `signal` in the `queryFn`. Never holds the token.
 */
export function useApiContext(): Omit<ApiContext, 'signal'> {
  const { crew, baseUrl } = useCrew()
  const { locale } = useLocale()
  return useMemo(() => ({ crew, baseUrl, locale }), [crew, baseUrl, locale])
}
