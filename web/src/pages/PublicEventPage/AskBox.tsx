import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useState, type FormEvent } from 'react'
import ErrorState from '../../components/ErrorState.tsx'
import Icon from '../../components/Icon.tsx'
import { t, translateError, useLocale } from '../../i18n/index.ts'
import {
  ASK_MAX_LENGTH,
  addQuestionId,
  classifyAskResponse,
  isQuestionLengthValid,
  questionLength,
  type AskOutcome,
} from '../../lib/model/ask.ts'
import { getRetryAfterSeconds, isApiError } from '../../lib/api/apiClient.ts'
import { postAsk } from '../../lib/api/contractApi.ts'
import type { DocumentSource } from '../../lib/api/contractTypes.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import QuestionTracker from './QuestionTracker.tsx'

type AskBoxProps = {
  slug: string
}

type AskResult = {
  /** The question as the Attendee sent it, shown back as plain text. */
  question: string
  outcome: AskOutcome
}

/**
 * Ask_Box of the Public_Event_Page (Requirement 7). Sends `POST /events/{slug}/ask`
 * with `{q}`, shows a sourced answer, an FAQ answer, a refusal or the
 * "forwarded" message, and saves forwarded ids for the Question_Tracker,
 * which it renders below the form. All API text is rendered as plain text.
 */
export default function AskBox({ slug }: AskBoxProps) {
  useLocale()
  const ctx = useApiContext()
  const inputId = useId()
  const hintId = useId()
  const counterId = useId()

  const [question, setQuestion] = useState('')
  const [result, setResult] = useState<AskResult | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [retryRemaining, setRetryRemaining] = useState(0)

  const mutation = useMutation({
    mutationFn: (q: string) => postAsk(ctx, slug, { q }),
  })

  // `rate_limited` countdown: one tick per second until submit is enabled again (Requirement 7.11).
  useEffect(() => {
    if (retryRemaining <= 0) return
    const timer = setTimeout(() => setRetryRemaining((remaining) => remaining - 1), 1000)
    return () => clearTimeout(timer)
  }, [retryRemaining])

  const length = questionLength(question)
  const valid = isQuestionLengthValid(question)
  const tooLong = length > ASK_MAX_LENGTH
  const canSubmit = valid && !mutation.isPending && retryRemaining <= 0

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    const asked = question
    setResult(null)
    setError(null)
    mutation.mutate(asked, {
      onSuccess: (body) => {
        const outcome = classifyAskResponse(body)
        if (outcome.kind === 'forwarded') addQuestionId(ctx.crew, slug, outcome.questionId)
        if (outcome.kind !== 'unrecognized') setQuestion('')
        setResult({ question: asked, outcome })
      },
      onError: (failure) => {
        setError(failure)
        const seconds = getRetryAfterSeconds(failure)
        if (seconds !== null && seconds > 0) setRetryRemaining(Math.ceil(seconds))
      },
    })
  }

  const rateLimited = isApiError(error) && error.code === 'rate_limited'

  return (
    <section aria-labelledby="ask-heading" className="flex min-w-0 flex-col gap-4">
      <h2 id="ask-heading" className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="question" className="size-5 text-link" />
        {t('ask.title')}
      </h2>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-base font-medium text-fg">
          {t('ask.label')}
        </label>
        <p id={hintId} className="text-sm text-fg-secondary">
          {t('ask.hint', { max: ASK_MAX_LENGTH })}
        </p>
        <textarea
          id={inputId}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          rows={3}
          aria-describedby={`${hintId} ${counterId}`}
          aria-invalid={tooLong || undefined}
          className="w-full min-w-0 resize-y rounded-md border border-line bg-code p-3 text-base text-fg focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        <p
          id={counterId}
          className={tooLong ? 'text-sm font-medium text-danger' : 'text-sm text-fg-muted'}
        >
          {tooLong
            ? t('ask.too_long', { max: ASK_MAX_LENGTH })
            : t('ask.char_count', { count: length, max: ASK_MAX_LENGTH })}
        </p>
        <button
          type="submit"
          disabled={!canSubmit}
          className="min-h-11 min-w-11 self-start rounded-md bg-accent px-5 text-base font-medium text-on-accent hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:bg-sunken disabled:text-fg-muted"
        >
          {mutation.isPending ? t('ask.submitting') : t('ask.submit')}
        </button>
      </form>

      {error !== null &&
        (rateLimited ? (
          <div role="alert" className="flex flex-col gap-1 rounded-md border border-danger/30 bg-danger/10 p-4 text-base text-danger">
            <p>{translateError('rate_limited')}</p>
            {retryRemaining > 0 && <p className="text-sm">{t('ask.retry_in', { seconds: retryRemaining })}</p>}
          </div>
        ) : (
          <ErrorState error={error} />
        ))}

      {result !== null && <AskResultView result={result} />}

      <QuestionTracker slug={slug} />
    </section>
  )
}

function AskResultView({ result }: { result: AskResult }) {
  const { outcome } = result

  if (outcome.kind === 'unrecognized') {
    // Not one of the Contract's shapes: generic error, no shape-specific UI (Requirement 7.14).
    return <ErrorState code="unrecognized_response" />
  }

  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-md border border-line bg-code p-4 text-fg">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-fg-muted">{t('ask.asked')}</p>
        <p className="text-base break-words whitespace-pre-line">{result.question}</p>
      </div>
      <OutcomeView outcome={outcome} />
    </div>
  )
}

function OutcomeView({ outcome }: { outcome: Exclude<AskOutcome, { kind: 'unrecognized' }> }) {
  switch (outcome.kind) {
    case 'document':
      return (
        <div className="flex flex-col gap-3">
          <Answer text={outcome.answer} lang={outcome.locale} />
          <SourceCitation source={outcome.source} />
        </div>
      )
    case 'faq':
      return (
        <div className="flex flex-col gap-2">
          <Answer text={outcome.answer} lang={outcome.locale} />
          <p className="self-start rounded-full bg-sunken px-3 py-1 text-sm font-medium text-fg">
            {t('ask.from_faq')}
          </p>
        </div>
      )
    case 'forwarded':
      return (
        <p role="status" className="rounded-md border border-info/30 bg-info/10 p-3 text-base text-info">
          {t('ask.forwarded')}
        </p>
      )
    case 'refused':
      return (
        <p role="status" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-base text-warning">
          {translateError(outcome.code)}
        </p>
      )
  }
}

function Answer({ text, lang }: { text: string; lang: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium text-fg-muted">{t('ask.answer')}</p>
      <p lang={lang} className="text-base break-words whitespace-pre-line">
        {text}
      </p>
    </div>
  )
}

/**
 * Source_Citation: `document`, `section` and `quote` exactly as returned,
 * as plain text and never translated (Requirements 7.3, 7.12, 7.13). Only the labels are translated.
 */
function SourceCitation({ source }: { source: DocumentSource }) {
  return (
    <figure className="flex flex-col gap-2 rounded-sm border-l-2 border-accent bg-panel p-3">
      <figcaption className="text-sm font-semibold text-fg">{t('ask.source_title')}</figcaption>
      <dl className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-3">
        <dt className="font-medium text-fg-muted">{t('ask.source_document')}</dt>
        <dd className="break-words text-fg">{source.document}</dd>
        <dt className="font-medium text-fg-muted">{t('ask.source_section')}</dt>
        <dd className="break-words text-fg">{source.section}</dd>
        <dt className="font-medium text-fg-muted">{t('ask.source_quote')}</dt>
        <dd className="break-words whitespace-pre-line text-fg">
          <blockquote>{source.quote}</blockquote>
        </dd>
      </dl>
    </figure>
  )
}
