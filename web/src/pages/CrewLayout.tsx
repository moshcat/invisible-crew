import { useMemo } from 'react'
import { Outlet, useParams } from 'react-router-dom'
import ErrorState from '../components/ErrorState.tsx'
import LoadingState from '../components/LoadingState.tsx'
import PageLayout from '../components/PageLayout.tsx'
import { useLocale } from '../i18n/index.ts'
import { CurrentCrewContext, useCrewRegistry, type CurrentCrew } from '../lib/crew/crewContext.ts'
import { resolveCrewBaseUrl } from '../lib/crew/crewRegistry.ts'
import { useCrewConfig } from '../lib/crew/useCrewConfig.ts'
import CrewNotFoundPage from './CrewNotFoundPage.tsx'

/**
 * Layout of every `/:crew/...` route. It resolves `:crew` against the
 * Crew_Registry (Requirements 1.4, 1.5) and only then loads `GET /crew`.
 */
export default function CrewLayout() {
  const { crew = '' } = useParams()
  const baseUrl = resolveCrewBaseUrl(useCrewRegistry(), crew)

  if (baseUrl === null) return <CrewNotFoundPage />
  return <LoadedCrew key={crew} crew={crew} baseUrl={baseUrl} />
}

type LoadedCrewProps = {
  crew: string
  baseUrl: string
}

/**
 * Loads `GET /crew` with React Query (Requirement 1.6), shows the translated
 * error with a retry button when it fails (1.7), and shows `displayName` as
 * the page heading once it loads (1.10).
 */
function LoadedCrew({ crew, baseUrl }: LoadedCrewProps) {
  useLocale()
  const query = useCrewConfig(crew, baseUrl)
  const config = query.data

  const current = useMemo<CurrentCrew | null>(
    () => (config === undefined ? null : { crew, baseUrl, config }),
    [crew, baseUrl, config],
  )

  if (current === null) {
    return (
      <PageLayout>
        {query.isError && !query.isFetching ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState />
        )}
      </PageLayout>
    )
  }

  return (
    <CurrentCrewContext.Provider value={current}>
      <PageLayout heading={current.config.displayName} crew={current.config}>
        <Outlet />
      </PageLayout>
    </CurrentCrewContext.Provider>
  )
}
