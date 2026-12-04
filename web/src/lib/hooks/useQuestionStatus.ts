import { useQuery } from '@tanstack/react-query'
import { isApiError } from '../api/apiClient.ts'
import { getQuestion } from '../api/contractApi.ts'
import { useApiContext } from '../crew/crewContext.ts'

/** Poll interval of `GET /questions/{id}` while the question is `pending` (Requirement 7.6). */
export const QUESTION_POLL_INTERVAL_MS = 30_000

/**
 * React Query key of one forwarded question. Built from the crew and the id
 * only, never the token. The answer is organizer text, so it does not depend on the locale.
 */
export function questionQueryKey(crew: string, id: string) {
  return [crew, 'questions', id] as const
}

/**
 * Loads `GET /questions/{id}` and polls it every 30 seconds while its status
 * is `pending` (Requirements 7.6, 7.8). Polling stops once the status is
 * `answered` (Requirement 7.7) or the question is `not_found` (Requirement 7.9).
 */
export function useQuestionStatus(id: string) {
  const ctx = useApiContext()

  return useQuery({
    queryKey: questionQueryKey(ctx.crew, id),
    queryFn: ({ signal }) => getQuestion({ ...ctx, signal }, id),
    refetchInterval: (query) => {
      const error = query.state.error
      if (isApiError(error) && error.code === 'not_found') return false
      return query.state.data?.status === 'answered' ? false : QUESTION_POLL_INTERVAL_MS
    },
    refetchIntervalInBackground: true,
    // An answered question never changes again, so no refetch on focus or remount either.
    staleTime: (query) => (query.state.data?.status === 'answered' ? Infinity : 0),
  })
}
