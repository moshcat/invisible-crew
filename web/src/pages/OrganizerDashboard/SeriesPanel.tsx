import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import ConfirmStep from '../../components/ConfirmStep.tsx'
import ErrorState from '../../components/ErrorState.tsx'
import { formatDate, formatNumber, t, translateError, useLocale, type MessageKey } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { postSeries, postSeriesException } from '../../lib/api/contractApi.ts'
import type {
  AgendaItem,
  CreateSeriesConfirmedResponse,
  CreateSeriesPreviewResponse,
  ExceptionAction,
  Occurrence,
  Recurrence,
  RecurrenceFreq,
  ReminderSpec,
  SeriesExceptionRequest,
  SeriesExceptionResponse,
  Weekday,
} from '../../lib/api/contractTypes.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import { KNOWN_FIELD_ERROR_CODES, mapFieldErrors, validationFields } from '../../lib/validation/mapFieldErrors.ts'
import { organizerMeta } from '../../lib/auth/organizerAuth.ts'
import {
  hasFieldErrors,
  validateExceptionForm,
  validateSeriesForm,
  type ExceptionFormValues,
  type SeriesFormValues,
} from '../../lib/validation/seriesValidation.ts'

type SeriesPanelProps = {
  /** Series slug from the route. Prefills the series form and names the series of the exception form. */
  slug: string
}

/** Field path -> field error code (a `FieldErrorCode`, `slug_taken`, or any code the server sent). */
type FieldErrors = Record<string, string>

const FREQS: readonly RecurrenceFreq[] = ['daily', 'weekly', 'monthly']
const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

const INPUT_CLASS =
  'min-h-11 w-full rounded-md border border-gray-400 bg-white px-3 text-base text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 aria-[invalid=true]:border-red-700'
const BUTTON_CLASS =
  'min-h-11 min-w-11 rounded-md border-2 border-gray-800 bg-white px-4 text-base font-semibold text-gray-900 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'
const SMALL_BUTTON_CLASS =
  'min-h-11 min-w-11 self-start rounded-md border border-gray-500 bg-white px-3 text-sm font-medium text-gray-900 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600'

// ---------------------------------------------------------------------------
// Form state <-> Contract values
// ---------------------------------------------------------------------------

type AgendaRow = { title: string; minutes: string; min_minutes: string }
type ReminderRow = { template: string; before_minutes: string }

type SeriesFormState = {
  slug: string
  title: string
  timezone: string
  location: string
  freq: RecurrenceFreq
  interval: string
  weekdays: Weekday[]
  start_date: string
  end: 'count' | 'until'
  count: string
  until: string
  start_time: string
  agenda: AgendaRow[]
  /** True: `reminders` is omitted and the crew defaults apply. */
  useDefaultReminders: boolean
  reminders: ReminderRow[]
}

type ExceptionFormState = {
  date: string
  action: ExceptionAction | ''
  to: string
}

const EMPTY_AGENDA_ROW: AgendaRow = { title: '', minutes: '', min_minutes: '' }
const EMPTY_REMINDER_ROW: ReminderRow = { template: '', before_minutes: '' }

function initialSeriesState(slug: string): SeriesFormState {
  return {
    slug,
    title: '',
    timezone: '',
    location: '',
    freq: 'weekly',
    interval: '1',
    weekdays: [],
    start_date: '',
    end: 'count',
    count: '',
    until: '',
    start_time: '',
    agenda: [{ ...EMPTY_AGENDA_ROW }],
    useDefaultReminders: true,
    reminders: [],
  }
}

function toNumber(raw: string): number {
  const value = raw.trim()
  return value === '' ? Number.NaN : Number(value)
}

/** The `POST /series` body (without `confirm`) for the current form state. */
function toSeriesValues(form: SeriesFormState): SeriesFormValues {
  const recurrence: Recurrence = {
    freq: form.freq,
    interval: toNumber(form.interval),
    ...(form.freq === 'weekly' ? { weekdays: WEEKDAYS.filter((day) => form.weekdays.includes(day)) } : {}),
    start_date: form.start_date.trim(),
    until: form.end === 'until' && form.until.trim() !== '' ? form.until.trim() : null,
    count: form.end === 'count' && form.count.trim() !== '' ? toNumber(form.count) : null,
  }
  const agenda: AgendaItem[] = form.agenda.map((row) => {
    const item: AgendaItem = { title: row.title.trim(), minutes: toNumber(row.minutes) }
    if (row.min_minutes.trim() !== '') item.min_minutes = toNumber(row.min_minutes)
    return item
  })
  const reminders: ReminderSpec[] = form.reminders.map((row) => ({
    template: row.template.trim(),
    before_minutes: toNumber(row.before_minutes),
  }))
  return {
    slug: form.slug.trim(),
    title: form.title.trim(),
    timezone: form.timezone.trim(),
    location: form.location.trim(),
    recurrence,
    start_time: form.start_time.trim(),
    agenda,
    ...(form.useDefaultReminders ? {} : { reminders }),
  }
}

/** The field paths the series form currently shows, as named by the Contract. */
function seriesFieldPaths(form: SeriesFormState): string[] {
  const paths = [
    'slug',
    'title',
    'timezone',
    'location',
    'recurrence',
    'recurrence.freq',
    'recurrence.interval',
    'recurrence.start_date',
    form.end === 'count' ? 'recurrence.count' : 'recurrence.until',
    'start_time',
    'agenda',
  ]
  if (form.freq === 'weekly') paths.push('recurrence.weekdays')
  form.agenda.forEach((_, index) => {
    paths.push(`agenda[${index}].title`, `agenda[${index}].minutes`, `agenda[${index}].min_minutes`)
  })
  if (!form.useDefaultReminders) {
    paths.push('reminders')
    form.reminders.forEach((_, index) => {
      paths.push(`reminders[${index}].template`, `reminders[${index}].before_minutes`)
    })
  }
  return paths
}

function toExceptionValues(form: ExceptionFormState): ExceptionFormValues {
  return {
    date: form.date.trim(),
    action: form.action,
    to: form.action === 'move' ? form.to.trim() : null,
  }
}

function toExceptionBody(values: ExceptionFormValues, confirm: boolean): SeriesExceptionRequest {
  return values.action === 'move'
    ? { date: values.date, action: 'move', to: values.to ?? '', confirm }
    : { date: values.date, action: 'skip', confirm }
}

function exceptionFieldPaths(form: ExceptionFormState): string[] {
  return form.action === 'move' ? ['date', 'action', 'to'] : ['date', 'action']
}

/** Stable key of form values, used to check that confirm sends exactly the previewed values. */
function valuesKey(values: unknown): string {
  return JSON.stringify(values)
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

function fieldMessage(code: string): string {
  if (code === 'slug_taken') return translateError('slug_taken')
  if (KNOWN_FIELD_ERROR_CODES.includes(code)) return t(`field_errors.${code}` as MessageKey)
  return t('field_errors.generic')
}

function detailsDate(details: unknown): string | null {
  if (typeof details !== 'object' || details === null) return null
  const date = (details as Record<string, unknown>).date
  return typeof date === 'string' && date !== '' ? date : null
}

/** Splits an ISO datetime with offset into its local date and `HH:MM`, as the server rendered it. */
function localParts(iso: string): { date: string; time: string } | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso)
  return match ? { date: match[1], time: match[2] } : null
}

function DateTimeText({ value }: { value: string }) {
  const parts = localParts(value)
  return (
    <time dateTime={value}>
      {parts ? `${formatDate(parts.date, undefined, undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ${parts.time}` : value}
    </time>
  )
}

function OccurrenceText({ occurrence }: { occurrence: Occurrence }) {
  const start = localParts(occurrence.start)
  const end = localParts(occurrence.end)
  return (
    <>
      <time dateTime={occurrence.date} className="font-medium">
        {formatDate(occurrence.date)}
      </time>{' '}
      <time dateTime={occurrence.start}>{start?.time ?? occurrence.start}</time>
      {'–'}
      <time dateTime={occurrence.end}>{end?.time ?? occurrence.end}</time>
      {occurrence.moved_from !== null && (
        <span className="ml-2 text-sm text-gray-700">
          {t('series_panel.moved_from', { date: formatDate(occurrence.moved_from) })}
        </span>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Field building blocks
// ---------------------------------------------------------------------------

function domId(base: string, path: string): string {
  return `${base}-${path.replace(/[^A-Za-z0-9_-]/g, '_')}`
}

function FieldErrorText({ id, code }: { id: string; code: string | undefined }) {
  if (code === undefined) return null
  return (
    <p id={id} data-field-error className="text-sm text-red-700">
      {fieldMessage(code)}
    </p>
  )
}

type TextFieldProps = {
  base: string
  path: string
  label: string
  value: string
  onChange: (value: string) => void
  errors: FieldErrors
  type?: 'text' | 'number' | 'date' | 'time'
  placeholder?: string
  hint?: string
}

function TextField({ base, path, label, value, onChange, errors, type = 'text', placeholder, hint }: TextFieldProps) {
  const id = domId(base, path)
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const code = errors[path]
  const describedBy = [hint !== undefined ? hintId : null, code !== undefined ? errorId : null]
    .filter(Boolean)
    .join(' ')
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        name={path}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={code !== undefined ? true : undefined}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        className={INPUT_CLASS}
      />
      {hint !== undefined && (
        <p id={hintId} className="text-sm text-gray-700">
          {hint}
        </p>
      )}
      <FieldErrorText id={errorId} code={code} />
    </div>
  )
}

function Fieldset({ legend, children, error }: { legend: string; children: ReactNode; error?: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-md border border-gray-300 p-3">
      <legend className="px-1 text-base font-semibold">{legend}</legend>
      {children}
      {error}
    </fieldset>
  )
}

/** Refreshes the cached series, today and announcements data (Requirement 12.15). */
function useRefreshSeriesData(): () => void {
  const queryClient = useQueryClient()
  const { crew } = useApiContext()
  return () => {
    void queryClient.invalidateQueries({ queryKey: [crew, 'series'] })
    void queryClient.invalidateQueries({ queryKey: [crew, 'events'] })
  }
}

// ---------------------------------------------------------------------------
// Series_Panel
// ---------------------------------------------------------------------------

/**
 * Series_Panel (Requirement 12): creates a series and adds exceptions, each
 * with a preview (`confirm: false`) and a Confirm_Step before `confirm: true`.
 */
export default function SeriesPanel({ slug }: SeriesPanelProps) {
  useLocale()
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} data-panel="series" className="flex flex-col gap-6">
      <h3 id={headingId} className="text-lg font-semibold">
        {t('series_panel.heading')}
      </h3>
      <SeriesForm slug={slug} />
      <ExceptionForm slug={slug} />
    </section>
  )
}

type SeriesPreviewState = {
  values: SeriesFormValues
  key: string
  response: CreateSeriesPreviewResponse
}

function SeriesForm({ slug }: { slug: string }) {
  const ctx = useApiContext()
  const refresh = useRefreshSeriesData()
  const base = useId()
  const [form, setForm] = useState<SeriesFormState>(() => initialSeriesState(slug))
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [preview, setPreview] = useState<SeriesPreviewState | null>(null)
  const [created, setCreated] = useState<CreateSeriesConfirmedResponse | null>(null)
  // Bumped on every edit, so a preview that returns after an edit is dropped.
  const editVersion = useRef(0)

  const previewMutation = useMutation({
    mutationKey: [ctx.crew, 'series', 'preview'],
    mutationFn: (values: SeriesFormValues) => postSeries(ctx, { ...values, confirm: false }),
    meta: organizerMeta(ctx.crew),
  })
  const confirmMutation = useMutation({
    mutationKey: [ctx.crew, 'series', 'confirm'],
    mutationFn: (values: SeriesFormValues) => postSeries(ctx, { ...values, confirm: true }),
    meta: organizerMeta(ctx.crew),
  })

  function update(change: (prev: SeriesFormState) => SeriesFormState) {
    editVersion.current += 1
    setForm(change)
    // Requirement 12.8: an edit discards the preview; a new one is required.
    setPreview(null)
    setCreated(null)
  }

  function set<K extends keyof SeriesFormState>(key: K, value: SeriesFormState[K]) {
    update((prev) => ({ ...prev, [key]: value }))
  }

  /** Shows a failed request at its fields. Returns true when the error was field-level. */
  function applyError(error: unknown): boolean {
    if (isApiError(error) && error.code === 'validation_failed') {
      const mapped = mapFieldErrors(validationFields(error.details), seriesFieldPaths(form))
      setFieldErrors(mapped.byPath)
      setErrorCode(mapped.unmapped > 0 || Object.keys(mapped.byPath).length === 0 ? 'validation_failed' : null)
      return true
    }
    if (isApiError(error) && error.code === 'slug_taken') {
      setFieldErrors({ slug: 'slug_taken' })
      setErrorCode(null)
      return true
    }
    setFieldErrors({})
    setErrorCode(isApiError(error) ? error.code : 'generic')
    return false
  }

  function submitPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreated(null)
    setPreview(null)
    const values = toSeriesValues(form)
    const errors = validateSeriesForm(values)
    if (hasFieldErrors(errors)) {
      setFieldErrors(errors)
      setErrorCode(null)
      return
    }
    setFieldErrors({})
    setErrorCode(null)
    const version = editVersion.current
    previewMutation.mutate(values, {
      onSuccess: (response) => {
        if (version !== editVersion.current || response.confirmed) return
        setPreview({ values, key: valuesKey(values), response })
      },
      onError: (error) => {
        if (version !== editVersion.current) return
        applyError(error)
      },
    })
  }

  function confirm() {
    if (preview === null) return
    // Requirement 12.7: confirm only the values that were previewed.
    if (valuesKey(toSeriesValues(form)) !== preview.key) {
      setPreview(null)
      return
    }
    confirmMutation.mutate(preview.values, {
      onSuccess: (response) => {
        setPreview(null)
        setErrorCode(null)
        if (response.confirmed) setCreated(response)
        refresh()
      },
      onError: (error) => {
        if (applyError(error)) setPreview(null)
      },
    })
  }

  const field = (path: string, label: MessageKey, key: 'slug' | 'title' | 'timezone' | 'location' | 'start_date' | 'start_time' | 'count' | 'until' | 'interval', type: TextFieldProps['type'] = 'text', placeholder?: string) => (
    <TextField
      base={base}
      path={path}
      label={t(label)}
      value={form[key]}
      onChange={(value) => set(key, value)}
      errors={fieldErrors}
      type={type}
      placeholder={placeholder}
    />
  )

  const groupError = (path: string) => <FieldErrorText id={domId(base, path) + '-error'} code={fieldErrors[path]} />

  return (
    <div className="flex flex-col gap-4">
      <form noValidate onSubmit={submitPreview} className="flex flex-col gap-4" aria-label={t('series_panel.create_heading')}>
        <h4 className="text-base font-semibold">{t('series_panel.create_heading')}</h4>
        {field('slug', 'series_panel.field_slug', 'slug', 'text', 'kelas-web-dasar')}
        {field('title', 'series_panel.field_title', 'title')}
        {field('timezone', 'series_panel.field_timezone', 'timezone', 'text', 'Asia/Makassar')}
        {field('location', 'series_panel.field_location', 'location')}

        <Fieldset legend={t('series_panel.recurrence_heading')} error={groupError('recurrence')}>
          <div className="flex flex-col gap-1">
            <label htmlFor={domId(base, 'recurrence.freq')} className="text-sm font-medium">
              {t('series_panel.field_freq')}
            </label>
            <select
              id={domId(base, 'recurrence.freq')}
              name="recurrence.freq"
              value={form.freq}
              onChange={(event) => set('freq', event.target.value as RecurrenceFreq)}
              aria-invalid={fieldErrors['recurrence.freq'] !== undefined ? true : undefined}
              aria-describedby={fieldErrors['recurrence.freq'] !== undefined ? domId(base, 'recurrence.freq') + '-error' : undefined}
              className={INPUT_CLASS}
            >
              {FREQS.map((freq) => (
                <option key={freq} value={freq}>
                  {t(`series_panel.freq_${freq}` as MessageKey)}
                </option>
              ))}
            </select>
            {groupError('recurrence.freq')}
          </div>
          {field('recurrence.interval', 'series_panel.field_interval', 'interval', 'number')}
          {form.freq === 'weekly' && (
            <fieldset
              className="flex flex-col gap-2"
              aria-invalid={fieldErrors['recurrence.weekdays'] !== undefined ? true : undefined}
              aria-describedby={fieldErrors['recurrence.weekdays'] !== undefined ? domId(base, 'recurrence.weekdays') + '-error' : undefined}
            >
              <legend className="text-sm font-medium">{t('series_panel.field_weekdays')}</legend>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((day) => (
                  <label key={day} className="flex min-h-11 items-center gap-2 rounded-md border border-gray-300 px-3">
                    <input
                      type="checkbox"
                      name="recurrence.weekdays"
                      value={day}
                      checked={form.weekdays.includes(day)}
                      onChange={(event) =>
                        update((prev) => ({
                          ...prev,
                          weekdays: event.target.checked
                            ? [...prev.weekdays, day]
                            : prev.weekdays.filter((d) => d !== day),
                        }))
                      }
                    />
                    {t(`series_panel.weekday_${day}` as MessageKey)}
                  </label>
                ))}
              </div>
              {groupError('recurrence.weekdays')}
            </fieldset>
          )}
          {field('recurrence.start_date', 'series_panel.field_start_date', 'start_date', 'date')}
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">{t('series_panel.field_end')}</legend>
            <div className="flex flex-wrap gap-4">
              {(['count', 'until'] as const).map((mode) => (
                <label key={mode} className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    name={`${base}-end`}
                    value={mode}
                    checked={form.end === mode}
                    onChange={() => set('end', mode)}
                  />
                  {t(mode === 'count' ? 'series_panel.end_count' : 'series_panel.end_until')}
                </label>
              ))}
            </div>
            {form.end === 'count'
              ? field('recurrence.count', 'series_panel.field_count', 'count', 'number')
              : field('recurrence.until', 'series_panel.field_until', 'until', 'date')}
          </fieldset>
        </Fieldset>

        {field('start_time', 'series_panel.field_start_time', 'start_time', 'time')}

        <Fieldset legend={t('series_panel.agenda_heading')} error={groupError('agenda')}>
          {form.agenda.map((row, index) => (
            <div key={index} className="flex flex-col gap-2 rounded-md border border-gray-200 p-3">
              <p className="text-sm font-semibold">{t('series_panel.agenda_item', { n: index + 1 })}</p>
              {(['title', 'minutes', 'min_minutes'] as const).map((key) => (
                <TextField
                  key={key}
                  base={base}
                  path={`agenda[${index}].${key}`}
                  label={t(`series_panel.agenda_${key}` as MessageKey)}
                  value={row[key]}
                  type={key === 'title' ? 'text' : 'number'}
                  errors={fieldErrors}
                  onChange={(value) =>
                    update((prev) => ({
                      ...prev,
                      agenda: prev.agenda.map((r, i) => (i === index ? { ...r, [key]: value } : r)),
                    }))
                  }
                />
              ))}
              {form.agenda.length > 1 && (
                <button
                  type="button"
                  className={SMALL_BUTTON_CLASS}
                  onClick={() => update((prev) => ({ ...prev, agenda: prev.agenda.filter((_, i) => i !== index) }))}
                >
                  {t('series_panel.agenda_remove')}
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className={SMALL_BUTTON_CLASS}
            onClick={() => update((prev) => ({ ...prev, agenda: [...prev.agenda, { ...EMPTY_AGENDA_ROW }] }))}
          >
            {t('series_panel.agenda_add')}
          </button>
        </Fieldset>

        <Fieldset legend={t('series_panel.reminders_heading')} error={!form.useDefaultReminders ? groupError('reminders') : undefined}>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={form.useDefaultReminders}
              onChange={(event) => set('useDefaultReminders', event.target.checked)}
            />
            {t('series_panel.reminders_default')}
          </label>
          {!form.useDefaultReminders && (
            <>
              {form.reminders.length === 0 && <p className="text-sm text-gray-700">{t('series_panel.reminders_none')}</p>}
              {form.reminders.map((row, index) => (
                <div key={index} className="flex flex-col gap-2 rounded-md border border-gray-200 p-3">
                  <p className="text-sm font-semibold">{t('series_panel.reminder_item', { n: index + 1 })}</p>
                  {(['template', 'before_minutes'] as const).map((key) => (
                    <TextField
                      key={key}
                      base={base}
                      path={`reminders[${index}].${key}`}
                      label={t(`series_panel.reminder_${key}` as MessageKey)}
                      value={row[key]}
                      type={key === 'template' ? 'text' : 'number'}
                      placeholder={key === 'template' ? 'reminder_day_before' : undefined}
                      errors={fieldErrors}
                      onChange={(value) =>
                        update((prev) => ({
                          ...prev,
                          reminders: prev.reminders.map((r, i) => (i === index ? { ...r, [key]: value } : r)),
                        }))
                      }
                    />
                  ))}
                  <button
                    type="button"
                    className={SMALL_BUTTON_CLASS}
                    onClick={() =>
                      update((prev) => ({ ...prev, reminders: prev.reminders.filter((_, i) => i !== index) }))
                    }
                  >
                    {t('series_panel.reminder_remove')}
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={SMALL_BUTTON_CLASS}
                onClick={() =>
                  update((prev) => ({ ...prev, reminders: [...prev.reminders, { ...EMPTY_REMINDER_ROW }] }))
                }
              >
                {t('series_panel.reminder_add')}
              </button>
            </>
          )}
        </Fieldset>

        {errorCode !== null && <ErrorState code={errorCode} />}

        <button type="submit" className={BUTTON_CLASS} disabled={previewMutation.isPending || confirmMutation.isPending}>
          {t(previewMutation.isPending ? 'series_panel.preview_pending' : 'series_panel.preview_submit')}
        </button>
      </form>

      {preview !== null && (
        <ConfirmStep
          titleKey="series_panel.confirm_title"
          confirmLabelKey="series_panel.confirm_yes"
          onConfirm={confirm}
          onCancel={() => setPreview(null)}
          pending={confirmMutation.isPending}
        >
          <SeriesPreview response={preview.response} />
        </ConfirmStep>
      )}

      {created !== null && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 p-3 text-base text-green-900">
          {t('series_panel.created', {
            occurrences: formatNumber(created.series.occurrence_count),
            reminders: formatNumber(created.reminder_count),
          })}
        </p>
      )}
    </div>
  )
}

function SeriesPreview({ response }: { response: CreateSeriesPreviewResponse }) {
  const { series, reminders, reminder_count } = response
  return (
    <div className="flex flex-col gap-4" data-preview="series">
      <p role="status" className="rounded-md bg-amber-50 p-3 text-amber-900">
        {t('series_panel.not_scheduled')}
      </p>
      <div className="flex flex-col gap-2">
        <h4 className="font-semibold">{t('series_panel.occurrences_heading')}</h4>
        <ol className="flex flex-col gap-1">
          {series.occurrences.map((occurrence) => (
            <li key={`${occurrence.date}-${occurrence.start}`} data-occurrence={occurrence.date}>
              <OccurrenceText occurrence={occurrence} />
            </li>
          ))}
        </ol>
        <p data-count="occurrences">
          {t('series_panel.occurrence_count', { count: formatNumber(series.occurrence_count) })}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <h4 className="font-semibold">{t('series_panel.reminders_preview_heading')}</h4>
        {reminders.length === 0 ? (
          <p>{t('series_panel.reminders_none')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {reminders.map((reminder, index) => (
              <li key={`${reminder.send_at}-${index}`} className="flex flex-col">
                <span className="text-sm text-gray-700">
                  {t('series_panel.reminder_send_at')} <DateTimeText value={reminder.send_at} />
                </span>
                <span>{reminder.text}</span>
              </li>
            ))}
          </ul>
        )}
        <p data-count="reminders">{t('series_panel.reminder_count', { count: formatNumber(reminder_count) })}</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Exception form
// ---------------------------------------------------------------------------

type ExceptionPreviewState = {
  values: ExceptionFormValues
  key: string
  response: SeriesExceptionResponse
}

function ExceptionForm({ slug }: { slug: string }) {
  const ctx = useApiContext()
  const refresh = useRefreshSeriesData()
  const base = useId()
  const [form, setForm] = useState<ExceptionFormState>({ date: '', action: '', to: '' })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [dateError, setDateError] = useState<string | null>(null)
  const [preview, setPreview] = useState<ExceptionPreviewState | null>(null)
  const [applied, setApplied] = useState(false)
  const editVersion = useRef(0)

  const previewMutation = useMutation({
    mutationKey: [ctx.crew, 'series', slug, 'exception', 'preview'],
    mutationFn: (values: ExceptionFormValues) => postSeriesException(ctx, slug, toExceptionBody(values, false)),
    meta: organizerMeta(ctx.crew),
  })
  const confirmMutation = useMutation({
    mutationKey: [ctx.crew, 'series', slug, 'exception', 'confirm'],
    mutationFn: (values: ExceptionFormValues) => postSeriesException(ctx, slug, toExceptionBody(values, true)),
    meta: organizerMeta(ctx.crew),
  })

  function update(patch: Partial<ExceptionFormState>) {
    editVersion.current += 1
    setForm((prev) => ({ ...prev, ...patch }))
    setPreview(null)
    setApplied(false)
  }

  function clearErrors() {
    setFieldErrors({})
    setErrorCode(null)
    setDateError(null)
  }

  function applyError(error: unknown): boolean {
    clearErrors()
    if (isApiError(error) && error.code === 'validation_failed') {
      const mapped = mapFieldErrors(validationFields(error.details), exceptionFieldPaths(form))
      setFieldErrors(mapped.byPath)
      if (mapped.unmapped > 0 || Object.keys(mapped.byPath).length === 0) setErrorCode('validation_failed')
      return true
    }
    if (isApiError(error) && (error.code === 'not_an_occurrence' || error.code === 'exception_conflict')) {
      const date = detailsDate(error.details)
      const key: MessageKey =
        error.code === 'not_an_occurrence'
          ? 'series_panel.error_not_an_occurrence'
          : 'series_panel.error_exception_conflict'
      setDateError(date !== null ? t(key, { date }) : translateError(error.code))
      return true
    }
    setErrorCode(isApiError(error) ? error.code : 'generic')
    return false
  }

  function submitPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setApplied(false)
    setPreview(null)
    const values = toExceptionValues(form)
    const errors = validateExceptionForm(values)
    clearErrors()
    if (hasFieldErrors(errors)) {
      setFieldErrors(errors)
      return
    }
    const version = editVersion.current
    previewMutation.mutate(values, {
      onSuccess: (response) => {
        if (version !== editVersion.current) return
        setPreview({ values, key: valuesKey(values), response })
      },
      onError: (error) => {
        if (version !== editVersion.current) return
        applyError(error)
      },
    })
  }

  function confirm() {
    if (preview === null) return
    if (valuesKey(toExceptionValues(form)) !== preview.key) {
      setPreview(null)
      return
    }
    confirmMutation.mutate(preview.values, {
      onSuccess: () => {
        setPreview(null)
        clearErrors()
        setApplied(true)
        refresh()
      },
      onError: (error) => {
        if (applyError(error)) setPreview(null)
      },
    })
  }

  const actionError = fieldErrors.action
  const actionErrorId = domId(base, 'action') + '-error'

  return (
    <div className="flex flex-col gap-4">
      <form noValidate onSubmit={submitPreview} className="flex flex-col gap-4" aria-label={t('series_panel.exception_heading')}>
        <h4 className="text-base font-semibold">{t('series_panel.exception_heading')}</h4>
        <TextField
          base={base}
          path="date"
          label={t('series_panel.exception_date')}
          type="date"
          value={form.date}
          errors={fieldErrors}
          onChange={(value) => update({ date: value })}
        />
        <fieldset
          className="flex flex-col gap-2"
          aria-invalid={actionError !== undefined ? true : undefined}
          aria-describedby={actionError !== undefined ? actionErrorId : undefined}
        >
          <legend className="text-sm font-medium">{t('series_panel.exception_action')}</legend>
          <div className="flex flex-wrap gap-4">
            {(['skip', 'move'] as const).map((action) => (
              <label key={action} className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name={`${base}-action`}
                  value={action}
                  checked={form.action === action}
                  onChange={() => update({ action })}
                />
                {t(action === 'skip' ? 'series_panel.action_skip' : 'series_panel.action_move')}
              </label>
            ))}
          </div>
          <FieldErrorText id={actionErrorId} code={actionError} />
        </fieldset>
        {form.action === 'move' && (
          <TextField
            base={base}
            path="to"
            label={t('series_panel.exception_to')}
            hint={t('series_panel.exception_to_hint')}
            placeholder="2027-02-07T09:00:00+08:00"
            value={form.to}
            errors={fieldErrors}
            onChange={(value) => update({ to: value })}
          />
        )}

        {dateError !== null && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-base text-red-900">
            {dateError}
          </p>
        )}
        {errorCode !== null && <ErrorState code={errorCode} />}

        <button type="submit" className={BUTTON_CLASS} disabled={previewMutation.isPending || confirmMutation.isPending}>
          {t(previewMutation.isPending ? 'series_panel.preview_pending' : 'series_panel.exception_submit')}
        </button>
      </form>

      {preview !== null && (
        <ConfirmStep
          titleKey="series_panel.exception_confirm_title"
          confirmLabelKey="series_panel.exception_confirm_yes"
          onConfirm={confirm}
          onCancel={() => setPreview(null)}
          pending={confirmMutation.isPending}
        >
          <ExceptionPreview response={preview.response} />
        </ConfirmStep>
      )}

      {applied && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 p-3 text-base text-green-900">
          {t('series_panel.exception_applied')}
        </p>
      )}
    </div>
  )
}

function ExceptionPreview({ response }: { response: SeriesExceptionResponse }) {
  const { exception, occurrence, reminders_cancelled, reminders_scheduled, notice } = response
  return (
    <div className="flex flex-col gap-3" data-preview="exception">
      <p role="status" className="rounded-md bg-amber-50 p-3 text-amber-900">
        {t('series_panel.exception_not_changed')}
      </p>
      {occurrence !== null ? (
        <div>
          <h4 className="font-semibold">{t('series_panel.exception_occurrence')}</h4>
          <p data-occurrence={occurrence.date}>
            <OccurrenceText occurrence={occurrence} />
          </p>
        </div>
      ) : (
        <p>{t('series_panel.exception_skipped', { date: formatDate(exception.date) })}</p>
      )}
      <p data-count="reminders_cancelled">
        {t('series_panel.reminders_cancelled', { count: formatNumber(reminders_cancelled) })}
      </p>
      <p data-count="reminders_scheduled">
        {t('series_panel.reminders_scheduled', { count: formatNumber(reminders_scheduled) })}
      </p>
      <div>
        <h4 className="font-semibold">{t('series_panel.notice_heading')}</h4>
        {notice !== null ? (
          <blockquote className="border-l-4 border-gray-300 pl-3">{notice.text}</blockquote>
        ) : (
          <p>{t('series_panel.no_notice')}</p>
        )}
      </div>
    </div>
  )
}
