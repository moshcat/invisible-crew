import { useCallback, useEffect, useState } from 'react'
import ErrorState from '../../components/ErrorState.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { t, useLocale } from '../../i18n/index.ts'
import { loadQuestionIds, removeQuestionId, subscribeQuestionIds } from '../../lib/model/ask.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import { useQuestionStatus } from '../../lib/hooks/useQuestionStatus.ts'

type QuestionTrackerProps = {
  slug: string
}

/**
 * Question_Tracker: the forwarded questions saved on this device for one event
 * (Requirement 7). On mount it reads the saved ids from `localStorage` and
 * resumes polling the pending ones (Requirement 7.8). Ids the Ask_Box saves
 * later are picked up through `subscribeQuestionIds`. An id that returns
 * `not_found` is removed from storage and shows the `not_found` message (Requirement 7.9).
 */
export default function QuestionTracker({ slug }: QuestionTrackerProps) {
  useLocale()
  const { crew } = useApiContext()
  const [ids, setIds] = useState<string[]>(() => loadQuestionIds(crew, slug))
  const [removed, setRemoved] = useState<string[]>([])

  useEffect(() => {
    // Re-read in case an id was saved between the first render and this subscription.
    setIds(loadQuestionIds(crew, slug))
    return subscribeQuestionIds(crew, slug, () => setIds(loadQuestionIds(crew, slug)))
  }, [crew, slug])

  const onNotFound = useCallback(
    (id: string) => {
      removeQuestionId(crew, slug, id)
      setRemoved((prev) => (prev.includes(id) ? prev : [...prev, id]))
    },
    [crew, slug],
  )

  const visible = Array.from(new Set(ids))
  if (visible.length === 0 && removed.length === 0) return null

  return (
    <section aria-labelledby="question-tracker-heading" className="flex min-w-0 flex-col gap-3">
      <h3 id="question-tracker-heading" className="text-lg font-semibold">
        {t('question_tracker.title')}
      </h3>
      {removed.map((id) => (
        <ErrorState key={`removed-${id}`} code="not_found" />
      ))}
      {visible.length > 0 && (
        <ol className="flex flex-col gap-3">
          {visible.map((id, index) => (
            <TrackedQuestion key={id} id={id} number={index + 1} onNotFound={onNotFound} />
          ))}
        </ol>
      )}
    </section>
  )
}

type TrackedQuestionProps = {
  id: string
  number: number
  onNotFound: (id: string) => void
}

function TrackedQuestion({ id, number, onNotFound }: TrackedQuestionProps) {
  const query = useQuestionStatus(id)
  const { data, error } = query
  const notFound = isApiError(error) && error.code === 'not_found'

  useEffect(() => {
    if (notFound) onNotFound(id)
  }, [notFound, id, onNotFound])

  if (notFound) return null

  return (
    <li
      data-question-id={id}
      className="flex min-w-0 flex-col gap-2 rounded-md border border-gray-200 bg-white p-3 text-gray-900"
    >
      <p className="text-sm font-medium text-gray-600">{t('question_tracker.item_label', { number })}</p>
      {data === undefined ? (
        query.isError ? (
          <ErrorState error={error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState />
        )
      ) : (
        <>
          {query.isRefetchError && data.status === 'pending' && (
            <p
              role="status"
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              {t('question_tracker.stale')}
            </p>
          )}
          {data.status === 'answered' && data.answer !== null ? (
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-green-800">{t('question_tracker.answered')}</p>
              {/* Organizer text: plain text only, never translated (Requirements 7.7, 7.12). */}
              <p className="text-base break-words whitespace-pre-line">{data.answer}</p>
            </div>
          ) : (
            <p role="status" className="text-base text-gray-700">
              {t('question_tracker.pending')}
            </p>
          )}
        </>
      )}
    </li>
  )
}
