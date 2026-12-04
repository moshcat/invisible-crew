import { useId, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ConfirmStep from '../../components/ConfirmStep.tsx'
import ErrorState from '../../components/ErrorState.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { formatDateTime, t, translateError, useLocale } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { getEventQuestions, postQuestionAnswer } from '../../lib/api/contractApi.ts'
import type { OrganizerQuestion, QuestionsResponse } from '../../lib/api/contractTypes.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import { organizerMeta } from '../../lib/auth/organizerAuth.ts'

/** Poll interval of the pending list while the inbox is open (Requirement 11.2). */
export const INBOX_POLL_INTERVAL_MS = 30_000

/** Allowed answer length in characters (docs/api.md, Requirement 11.4). */
export const ANSWER_MIN_LENGTH = 1
export const ANSWER_MAX_LENGTH = 2000

/** React Query key of the pending list. Built from the crew and slug only, never the token. */
export function pendingQuestionsQueryKey(crew: string, slug: string) {
  return [crew, 'events', slug, 'questions', 'pending'] as const
}

/** Length in Unicode code points, so an emoji counts as one character. */
export function answerLength(answer: string): number {
  return Array.from(answer).length
}

export type AnswerProblem = 'empty' | 'too_long' | null

/** Checks the 1 to 2000 character rule. Whitespace-only text counts as empty. */
export function answerProblem(answer: string): AnswerProblem {
  if (answer.trim() === '' || answerLength(answer) < ANSWER_MIN_LENGTH) return 'empty'
  if (answerLength(answer) > ANSWER_MAX_LENGTH) return 'too_long'
  return null
}

/** The Organizer's own time zone, used to show `asked_at`. */
function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

type Notice = { kind: 'sent' } | { kind: 'already_answered' }

/**
 * Question_Inbox (Requirement 11). Lists pending forwarded questions newest
 * first, polls every 30 seconds and lets the Organizer answer each one,
 * optionally adding the pair to the FAQ after a Confirm_Step.
 */
export default function QuestionInbox({ slug }: { slug: string }) {
  useLocale()
  const ctx = useApiContext()
  const headingId = useId()
  const [notice, setNotice] = useState<Notice | null>(null)

  const query = useQuery({
    queryKey: pendingQuestionsQueryKey(ctx.crew, slug),
    queryFn: ({ signal }) => getEventQuestions({ ...ctx, signal }, slug, { status: 'pending' }),
    refetchInterval: INBOX_POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
    meta: organizerMeta(ctx.crew),
  })

  let body
  if (query.isPending) {
    body = <LoadingState />
  } else if (query.isError && query.data === undefined) {
    body = <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  } else {
    const questions = query.data?.questions ?? []
    body =
      questions.length === 0 ? (
        <p className="text-base text-gray-700">{t('inbox.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {questions.map((question) => (
            <li key={question.id}>
              <QuestionItem slug={slug} question={question} onNotice={setNotice} />
            </li>
          ))}
        </ul>
      )
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h3 id={headingId} className="text-lg font-semibold">
        {t('inbox.title')}
      </h3>
      <div role="status" aria-live="polite">
        {notice?.kind === 'sent' && (
          <p className="rounded-md border border-green-200 bg-green-50 p-3 text-base text-green-900">
            {t('inbox.sent')}
          </p>
        )}
        {notice?.kind === 'already_answered' && (
          <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-base text-amber-900">
            {translateError('question_already_answered')}
          </p>
        )}
      </div>
      {body}
    </section>
  )
}

const BUTTON_CLASS =
  'min-h-11 min-w-11 self-start rounded-md border-2 border-gray-800 bg-white px-4 text-base font-semibold text-gray-900 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

type QuestionItemProps = {
  slug: string
  question: OrganizerQuestion
  onNotice: (notice: Notice | null) => void
}

function QuestionItem({ slug, question, onNotice }: QuestionItemProps) {
  const ctx = useApiContext()
  const queryClient = useQueryClient()
  const answerId = useId()
  const hintId = useId()
  const problemId = useId()
  const [answer, setAnswer] = useState('')
  const [addToFaq, setAddToFaq] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [shownProblem, setShownProblem] = useState<AnswerProblem>(null)

  const listKey = pendingQuestionsQueryKey(ctx.crew, slug)

  const mutation = useMutation({
    mutationFn: (body: { answer: string; add_to_faq: boolean }) => postQuestionAnswer(ctx, question.id, body),
    meta: organizerMeta(ctx.crew),
    onSuccess: () => {
      // Remove the answered question from the pending list (Requirement 11.7).
      queryClient.setQueryData<QuestionsResponse>(listKey, (old) =>
        old === undefined ? old : { ...old, questions: old.questions.filter((q) => q.id !== question.id) },
      )
      onNotice({ kind: 'sent' })
    },
    onError: (error) => {
      setConfirming(false)
      if (isApiError(error) && error.code === 'question_already_answered') {
        // Someone else answered it: show the message and reload the list (Requirement 11.8).
        onNotice({ kind: 'already_answered' })
        void queryClient.invalidateQueries({ queryKey: listKey })
      }
    },
  })

  const send = () => {
    mutation.mutate({ answer, add_to_faq: addToFaq })
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problem = answerProblem(answer)
    setShownProblem(problem)
    if (problem !== null) return
    onNotice(null)
    if (addToFaq) {
      setConfirming(true)
      return
    }
    send()
  }

  const length = answerLength(answer)
  const errorCode =
    mutation.isError && !(isApiError(mutation.error) && mutation.error.code === 'question_already_answered')
      ? mutation.error
      : null

  return (
    <article className="flex flex-col gap-3 rounded-md border border-gray-300 bg-white p-4">
      {/* `q` is attendee text: rendered as a plain text node, never as HTML (Requirement 11.3). */}
      <p className="whitespace-pre-wrap break-words text-base">{question.q}</p>
      <p className="text-sm text-gray-700">
        {t('inbox.asked_at')}{' '}
        <time dateTime={question.asked_at}>{formatDateTime(question.asked_at, viewerTimeZone())}</time>
      </p>

      {confirming ? (
        <ConfirmStep
          titleKey="inbox.confirm_title"
          confirmLabelKey="inbox.confirm_yes"
          pending={mutation.isPending}
          onConfirm={send}
          onCancel={() => setConfirming(false)}
        >
          <p>{t('inbox.confirm_body')}</p>
          <p className="mt-2 whitespace-pre-wrap break-words rounded-md bg-gray-50 p-3">{answer}</p>
        </ConfirmStep>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
          <label htmlFor={answerId} className="text-base font-medium">
            {t('inbox.answer_label')}
          </label>
          <textarea
            id={answerId}
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value)
              if (shownProblem !== null) setShownProblem(null)
            }}
            rows={4}
            aria-invalid={shownProblem !== null}
            aria-describedby={shownProblem !== null ? `${hintId} ${problemId}` : hintId}
            disabled={mutation.isPending}
            className="w-full rounded-md border border-gray-400 p-3 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          />
          <p id={hintId} className="text-sm text-gray-700">
            {t('inbox.answer_hint', { count: length, max: ANSWER_MAX_LENGTH })}
          </p>
          {shownProblem !== null && (
            <p id={problemId} role="alert" className="text-sm text-red-800">
              {t(shownProblem === 'empty' ? 'inbox.answer_empty' : 'inbox.answer_too_long', {
                max: ANSWER_MAX_LENGTH,
              })}
            </p>
          )}
          <label className="flex min-h-11 items-center gap-3 text-base">
            <input
              type="checkbox"
              role="switch"
              checked={addToFaq}
              aria-checked={addToFaq}
              onChange={(event) => setAddToFaq(event.target.checked)}
              disabled={mutation.isPending}
              className="size-5"
            />
            {t('inbox.add_to_faq')}
          </label>
          {errorCode !== null && <ErrorState error={errorCode} />}
          <button type="submit" disabled={mutation.isPending} className={BUTTON_CLASS}>
            {t('inbox.submit')}
          </button>
        </form>
      )}
    </article>
  )
}
