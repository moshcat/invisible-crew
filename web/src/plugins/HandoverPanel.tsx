import { useQuery } from '@tanstack/react-query'
import Markdown from 'react-markdown'
import ErrorState from '../components/ErrorState.tsx'
import LoadingState from '../components/LoadingState.tsx'
import { t, useLocale } from '../i18n/index.ts'
import { isApiError } from '../lib/api/apiClient.ts'
import { getHandover } from '../lib/api/contractApi.ts'
import { useApiContext } from '../lib/crew/crewContext.ts'
import { organizerMeta } from '../lib/auth/organizerAuth.ts'

/**
 * Handover_Panel (Requirement 18): loads the handover document of a program
 * and renders its Markdown with raw HTML disabled (react-markdown ignores raw
 * HTML unless a rehype-raw plugin is added).
 */
export default function HandoverPanel({ slug }: { slug: string }) {
  useLocale()
  const ctx = useApiContext()
  const handover = useQuery({
    queryKey: ['handover', ctx.crew, slug, ctx.locale],
    queryFn: ({ signal }) => getHandover({ ...ctx, signal }, slug),
    meta: organizerMeta(ctx.crew),
  })
  return (
    <section aria-label={t('handover.heading')} className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('handover.heading')}</h2>
      {handover.isPending && <LoadingState />}
      {handover.isError && (
        <ErrorState
          code={
            isApiError(handover.error) &&
            (handover.error.code === 'program_not_confirmed' || handover.error.code === 'kind_not_supported')
              ? handover.error.code
              : undefined
          }
          error={handover.error}
          onRetry={() => void handover.refetch()}
        />
      )}
      {handover.data && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-fg-secondary">{t('handover.generated_at', { date: handover.data.generated_at })}</p>
          <div className="[&_h1]:text-2xl [&_h1]:font-bold [&_h2]:mt-3 [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:pl-6">
            <Markdown skipHtml>{handover.data.content}</Markdown>
          </div>
        </div>
      )}
    </section>
  )
}
