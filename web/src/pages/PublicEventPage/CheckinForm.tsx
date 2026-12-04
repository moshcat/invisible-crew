import { useMutation } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import ErrorState from '../../components/ErrorState.tsx'
import Icon from '../../components/Icon.tsx'
import { t, useLocale } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import {
  CHECKIN_NAME_MAX,
  checkinNameLength,
  isCheckinNameValid,
  loadAttendeeId,
  saveAttendeeId,
} from '../../lib/model/checkin.ts'
import { postCheckin } from '../../lib/api/contractApi.ts'
import type { CheckinResponse } from '../../lib/api/contractTypes.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'

/** Time of day written in the ISO string, i.e. the event's own offset. */
function timeOfDay(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(iso)?.[1] ?? iso
}

function opensAtOf(error: unknown): string | null {
  if (!isApiError(error) || error.code !== 'checkin_closed') return null
  const details = error.details
  if (typeof details !== 'object' || details === null) return null
  const value = (details as Record<string, unknown>).opens_at
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * Public check-in form (Requirement 16.3 to 16.8). Sends `name`, `code` and the
 * saved `attendee_id`, saves the returned id and shows the attendance. The name
 * is rendered as plain text.
 */
export default function CheckinForm({ slug }: { slug: string }) {
  useLocale()
  const ctx = useApiContext()
  const nameId = useId()
  const hintId = useId()
  const codeId = useId()

  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [result, setResult] = useState<CheckinResponse | null>(null)
  const [error, setError] = useState<unknown>(null)

  const mutation = useMutation({
    mutationFn: (body: { name: string; code: string }) => {
      const attendeeId = loadAttendeeId(ctx.crew, slug)
      return postCheckin(ctx, slug, attendeeId === null ? body : { ...body, attendee_id: attendeeId })
    },
  })

  const nameValid = isCheckinNameValid(name)
  const canSubmit = nameValid && code.trim() !== '' && !mutation.isPending

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    setResult(null)
    setError(null)
    mutation.mutate(
      { name, code: code.trim() },
      {
        onSuccess: (body) => {
          saveAttendeeId(ctx.crew, slug, body.attendee_id)
          setResult(body)
        },
        onError: (failure) => setError(failure),
      },
    )
  }

  const opensAt = opensAtOf(error)
  const inputClass =
    'min-h-11 w-full min-w-0 rounded-md border border-line bg-code px-3 text-base text-fg focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus'

  return (
    <section aria-labelledby={`${nameId}-heading`} data-section="checkin" className="flex min-w-0 flex-col gap-4">
      <h2 id={`${nameId}-heading`} className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="ticket" className="size-5 text-link" />
        {t('checkin.form_heading')}
      </h2>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2">
        <label htmlFor={nameId} className="text-base font-medium text-fg">
          {t('checkin.name_label')}
        </label>
        <input
          id={nameId}
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-describedby={hintId}
          aria-invalid={checkinNameLength(name) > CHECKIN_NAME_MAX || undefined}
          autoComplete="name"
          className={inputClass}
        />
        <p id={hintId} className="text-sm text-fg-muted">
          {t('checkin.name_hint', { max: CHECKIN_NAME_MAX })}
        </p>
        <label htmlFor={codeId} className="text-base font-medium text-fg">
          {t('checkin.code_input_label')}
        </label>
        <input
          id={codeId}
          type="text"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          className={`${inputClass} font-mono uppercase tracking-widest`}
        />
        <button
          type="submit"
          disabled={!canSubmit}
          className="min-h-11 min-w-11 self-start rounded-md bg-accent px-5 text-base font-medium text-on-accent hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-line-strong"
        >
          {mutation.isPending ? t('checkin.submitting') : t('checkin.submit')}
        </button>
      </form>

      {error !== null && (
        <div className="flex flex-col gap-2">
          <ErrorState error={error} />
          {opensAt !== null && (
            <p className="text-base text-fg-secondary">{t('checkin.opens_at_time', { time: timeOfDay(opensAt) })}</p>
          )}
        </div>
      )}

      {result !== null && (
        <div role="status" className="flex flex-col gap-1 rounded-md border border-success/30 bg-success/10 p-4 text-base text-success">
          <p>{result.already_checked_in ? t('checkin.already') : t('checkin.success')}</p>
          <p className="break-words">{name}</p>
          <p>{t('checkin.attendance', { attended: result.attendance.attended, total: result.attendance.total })}</p>
        </div>
      )}
    </section>
  )
}
