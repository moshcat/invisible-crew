import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import ErrorState from '../../components/ErrorState.tsx'
import LoadingState from '../../components/LoadingState.tsx'
import { formatDate, formatNumber, t, type MessageKey } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { getRecap, postLesson } from '../../lib/api/contractApi.ts'
import type { Lesson, RecapResponse } from '../../lib/api/contractTypes.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import { KNOWN_FIELD_ERROR_CODES, mapFieldErrors, validationFields } from '../../lib/validation/mapFieldErrors.ts'
import { organizerMeta } from '../../lib/auth/organizerAuth.ts'

export const LESSON_MIN_CHARS = 1
export const LESSON_MAX_CHARS = 1000

const BUTTON_CLASS =
  'min-h-11 min-w-11 rounded-md border-2 border-gray-800 bg-white px-4 text-base font-semibold text-gray-900 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

/** Length in code points, not UTF-16 units (Requirement 17.3). */
export function lessonLength(text: string): number {
  return [...text].length
}

/** Lessons newest first. */
export function sortLessonsNewestFirst(lessons: readonly Lesson[]): Lesson[] {
  return [...lessons].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

function fieldMessage(code: string): string {
  if (KNOWN_FIELD_ERROR_CODES.includes(code)) return t(`field_errors.${code}` as MessageKey)
  return t('field_errors.generic')
}

/**
 * Recap_Panel (Requirement 17), for the `archivist` role. Shows attendance
 * statistics, the per-date table and the lessons (plain text, newest first),
 * and records a new lesson of 1 to 1000 characters.
 */
export default function RecapPanel({ slug }: { slug: string }) {
  const ctx = useApiContext()
  const queryClient = useQueryClient()
  const headingId = useId()
  const inputId = useId()
  const hintId = useId()
  const errorId = useId()
  const [text, setText] = useState('')
  const [fieldCode, setFieldCode] = useState<string | null>(null)
  const [pageError, setPageError] = useState<unknown>(null)

  const queryKey = [ctx.crew, 'events', slug, 'recap']
  const recap = useQuery({
    queryKey,
    queryFn: () => getRecap(ctx, slug),
    meta: organizerMeta(ctx.crew),
  })

  const mutation = useMutation({
    mutationFn: (value: string) => postLesson(ctx, slug, { text: value }),
    meta: organizerMeta(ctx.crew),
    onSuccess: (lesson) => {
      setText('')
      setFieldCode(null)
      setPageError(null)
      queryClient.setQueryData<RecapResponse>(queryKey, (old) =>
        old === undefined ? old : { ...old, lessons: [lesson, ...old.lessons.filter((l) => l.id !== lesson.id)] },
      )
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: (error) => {
      if (isApiError(error) && error.code === 'validation_failed') {
        const mapped = mapFieldErrors(validationFields(error.details), ['text'])
        setFieldCode(mapped.byPath.text ?? null)
        setPageError(mapped.unmapped > 0 || mapped.byPath.text === undefined ? error : null)
      } else {
        setFieldCode(null)
        setPageError(error)
      }
    },
  })

  const length = lessonLength(text)
  const valid = length >= LESSON_MIN_CHARS && length <= LESSON_MAX_CHARS

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || mutation.isPending) return
    setFieldCode(null)
    setPageError(null)
    mutation.mutate(text)
  }

  return (
    <section aria-labelledby={headingId} data-panel="recap" className="flex flex-col gap-4">
      <h3 id={headingId} className="text-lg font-semibold">
        {t('recap.heading')}
      </h3>

      {recap.isPending && <LoadingState />}
      {recap.isError && <ErrorState error={recap.error} onRetry={() => void recap.refetch()} />}
      {recap.data !== undefined && <Stats data={recap.data} />}

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-base font-medium">
          {t('recap.lesson_label')}
        </label>
        <textarea
          id={inputId}
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={4}
          aria-describedby={fieldCode === null ? hintId : `${hintId} ${errorId}`}
          aria-invalid={fieldCode !== null || length > LESSON_MAX_CHARS}
          className="min-h-11 w-full rounded-md border border-gray-400 px-3 py-2 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        />
        <p id={hintId} className="text-sm text-gray-600">
          {t('recap.lesson_hint', { count: length, max: LESSON_MAX_CHARS })}
        </p>
        {fieldCode !== null && (
          <p id={errorId} role="alert" className="text-base text-red-800">
            {fieldMessage(fieldCode)}
          </p>
        )}
        <button type="submit" disabled={!valid || mutation.isPending} className={`${BUTTON_CLASS} self-start`}>
          {mutation.isPending ? t('common.loading') : t('recap.lesson_submit')}
        </button>
      </form>

      {pageError !== null && <ErrorState error={pageError} />}
    </section>
  )
}

function Stats({ data }: { data: RecapResponse }) {
  const lessons = sortLessonsNewestFirst(data.lessons)
  const stats: [MessageKey, string][] = [
    ['recap.held', formatNumber(data.held)],
    ['recap.upcoming', formatNumber(data.upcoming)],
    ['recap.attendees_unique', formatNumber(data.attendees_unique)],
    ['recap.checkins_total', formatNumber(data.checkins_total)],
    ['recap.checkins_avg', formatNumber(data.checkins_avg, undefined, { maximumFractionDigits: 1 })],
    ['recap.returning_rate', formatNumber(data.returning_rate, undefined, { style: 'percent', maximumFractionDigits: 0 })],
  ]
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {stats.map(([key, value]) => (
          <div key={key} className="rounded-md border border-gray-300 bg-white p-3">
            <dt className="text-sm text-gray-700">{t(key)}</dt>
            <dd className="text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-1">
        <h4 className="text-base font-semibold">{t('recap.by_date')}</h4>
        {data.by_date.length === 0 ? (
          <p className="text-base text-gray-700">{t('recap.by_date_empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-base">
              <thead>
                <tr>
                  <th scope="col" className="py-1 pr-4">{t('recap.col_date')}</th>
                  <th scope="col" className="py-1 pr-4">{t('recap.col_checkins')}</th>
                  <th scope="col" className="py-1">{t('recap.col_delay')}</th>
                </tr>
              </thead>
              <tbody>
                {data.by_date.map((row) => (
                  <tr key={row.date} className="border-t border-gray-200">
                    <td className="py-1 pr-4">{formatDate(row.date)}</td>
                    <td className="py-1 pr-4">{formatNumber(row.checkins)}</td>
                    <td className="py-1">{t('recap.minutes_value', { minutes: row.delay_minutes })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <h4 className="text-base font-semibold">{t('recap.lessons')}</h4>
        {lessons.length === 0 ? (
          <p className="text-base text-gray-700">{t('recap.lessons_empty')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lessons.map((lesson) => (
              <li key={lesson.id} className="rounded-md border border-gray-300 bg-white p-3">
                {/* Plain text, never HTML (Requirement 17.2). */}
                <p className="whitespace-pre-line text-base">{lesson.text}</p>
                <time dateTime={lesson.created_at} className="text-sm text-gray-600">
                  {formatDate(lesson.created_at)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
