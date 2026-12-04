import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { isApiError } from './apiClient.ts'
import { handleOrganizerAuthError } from '../auth/organizerAuth.ts'

const MAX_RETRIES = 2

/**
 * Retries only failures that may pass on a second try: `network_error` and
 * 5xx responses. Contract errors such as `not_found` or `rate_limited` are
 * shown at once, because repeating the request gives the same answer.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false
  if (!isApiError(error)) return false
  if (error.code === 'network_error') return true
  return error.status !== null && error.status >= 500
}

/**
 * The app's React Query client. Mutations are never retried automatically.
 *
 * The caches route every failure through `handleOrganizerAuthError`, which
 * clears the saved token on `organizer_token_required` / `organizer_token_invalid`
 * so the `TokenGate` shows the "organizer link is invalid" screen (Requirement 9.7).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => handleOrganizerAuthError(error, query.meta, query.queryKey),
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _onMutateResult, mutation) =>
        handleOrganizerAuthError(error, mutation.meta, mutation.options.mutationKey),
    }),
    defaultOptions: {
      queries: { retry: shouldRetry },
      mutations: { retry: false },
    },
  })
}
