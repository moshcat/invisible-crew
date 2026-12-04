import { useId, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import ConfirmStep from '../../components/ConfirmStep.tsx'
import ErrorState from '../../components/ErrorState.tsx'
import Icon from '../../components/Icon.tsx'
import { formatDate, formatNumber, intlLocale, t, translateError, useLocale, type MessageKey } from '../../i18n/index.ts'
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
  'min-h-11 w-full min-w-0 rounded-sm border border-line bg-code px-3 text-base text-fg focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus aria-[invalid=true]:border-danger'
/** Secondary action: outline. */
const BUTTON_CLASS =
  'inline-flex min-h-11 min-w-11 items-center justify-center self-start rounded-md border border-line-strong bg-transparent px-4 text-sm font-medium text-fg hover:border-accent hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:opacity-60'
/** The one main action of a step. */
const PRIMARY_BUTTON_CLASS =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md bg-accent px-5 text-sm font-medium text-on-accent hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:opacity-60'
/** Low-emphasis action such as "add item" or "back". */
const TEXT_BUTTON_CLASS =
  'inline-flex min-h-11 items-center gap-1.5 self-start rounded-sm px-2 text-sm font-medium text-link hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed'
const ICON_BUTTON_CLASS =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-fg-muted hover:bg-danger/10 hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-focus'

/** The Organizer's own time zone, as the default of a new series. */
function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}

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
    timezone: browserTimeZone(),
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
        <span className="ml-2 text-sm text-fg-secondary">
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
    <p id={id} data-field-error className="text-sm text-danger">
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
  /** Extra classes of the label, e.g. `sr-only` when a column header names the field. */
  labelClassName?: string
  inputClassName?: string
}

function TextField({
  base,
  path,
  label,
  value,
  onChange,
  errors,
  type = 'text',
  placeholder,
  hint,
  labelClassName = '',
  inputClassName = '',
}: TextFieldProps) {
  const id = domId(base, path)
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const code = errors[path]
  const describedBy = [hint !== undefined ? hintId : null, code !== undefined ? errorId : null]
    .filter(Boolean)
    .join(' ')
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={labelClassName === '' ? 'text-sm font-medium' : labelClassName}>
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
        className={`${INPUT_CLASS} ${inputClassName}`}
      />
      {hint !== undefined && (
        <p id={hintId} className="text-xs text-fg-muted">
          {hint}
        </p>
      )}
      <FieldErrorText id={errorId} code={code} />
    </div>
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
      {/* The dashboard header already shows the panel title. */}
      <h3 id={headingId} className="sr-only">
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

type StepId = 'info' | 'schedule' | 'agenda' | 'review'
const STEPS: readonly StepId[] = ['info', 'schedule', 'agenda', 'review']
const STEP_LABEL: Record<StepId, MessageKey> = {
  info: 'series_panel.step_info',
  schedule: 'series_panel.step_schedule',
  agenda: 'series_panel.step_agenda',
  review: 'series_panel.step_review',
}

/** The step that shows a field path, so a failed check can open it. */
function stepOfPath(path: string): StepId {
  if (path === 'slug' || path === 'title' || path === 'location') return 'info'
  if (path === 'timezone' || path === 'start_time' || path.startsWith('recurrence')) return 'schedule'
  if (path.startsWith('agenda') || path.startsWith('reminders')) return 'agenda'
  return 'review'
}

function firstErrorStep(errors: FieldErrors): StepId | null {
  const withErrors = new Set(Object.keys(errors).map(stepOfPath))
  return STEPS.find((id) => withErrors.has(id)) ?? null
}

/** `Kelas Web Dasar!` -> `kelas-web-dasar`, within the Contract's 64 characters. */
function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 64)
    .replace(/-+$/, '')
}

/** `HH:MM` plus minutes, wrapping at midnight. `null` for an incomplete time. */
function addToTime(hhmm: string, minutes: number): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim())
  if (match === null) return null
  const total = (((Number(match[1]) * 60 + Number(match[2]) + minutes) % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function agendaTotal(form: SeriesFormState): number {
  return form.agenda.reduce((sum, row) => {
    const value = toNumber(row.minutes)
    return Number.isFinite(value) && value > 0 ? sum + value : sum
  }, 0)
}

/** One readable line of the schedule, e.g. "Setiap Sabtu · pukul 09:00 · 6 pertemuan · mulai 9 Jan 2027". */
function scheduleSummary(form: SeriesFormState): string | null {
  if (form.start_date.trim() === '') return null
  if (form.freq === 'weekly' && form.weekdays.length === 0) return null
  const interval = toNumber(form.interval)
  const many = Number.isInteger(interval) && interval > 1
  let head: string
  if (form.freq === 'weekly') {
    const days = new Intl.ListFormat(intlLocale(), { type: 'conjunction' }).format(
      WEEKDAYS.filter((day) => form.weekdays.includes(day)).map((day) => t(`series_panel.weekday_${day}` as MessageKey)),
    )
    head = many ? t('series_panel.summary_weekly_n', { n: interval, days }) : t('series_panel.summary_weekly', { days })
  } else {
    head = t(`series_panel.summary_${form.freq}${many ? '_n' : ''}` as MessageKey, { n: interval })
  }
  const parts = [head]
  if (addToTime(form.start_time, 0) !== null) parts.push(t('series_panel.summary_time', { time: form.start_time.trim() }))
  if (form.end === 'count' && form.count.trim() !== '') parts.push(t('series_panel.summary_count', { count: form.count.trim() }))
  if (form.end === 'until' && form.until.trim() !== '') {
    parts.push(t('series_panel.summary_until', { date: formatDate(form.until.trim()) }))
  }
  parts.push(t('series_panel.summary_from', { date: formatDate(form.start_date.trim()) }))
  return parts.join(' · ')
}

/** Chip look for a visually hidden checkbox or radio inside a `<label>`. */
const CHIP_CLASS =
  'flex min-h-11 cursor-pointer items-center rounded-full border border-line px-4 text-sm text-fg-secondary hover:border-line-strong has-[:checked]:border-accent has-[:checked]:bg-accent/15 has-[:checked]:text-link has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus'

const SUMMARY_CLASS =
  'flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-fg-muted hover:text-fg [&::-webkit-details-marker]:hidden'

function SeriesForm({ slug }: { slug: string }) {
  const ctx = useApiContext()
  const refresh = useRefreshSeriesData()
  const base = useId()
  const [form, setForm] = useState<SeriesFormState>(() => initialSeriesState(slug))
  const [step, setStep] = useState<StepId>('info')
  // The route names the slug; only an empty one follows the title.
  const [slugEdited, setSlugEdited] = useState(slug !== '')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [minOpen, setMinOpen] = useState(false)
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

  function setTitle(value: string) {
    update((prev) => ({ ...prev, title: value, slug: slugEdited ? prev.slug : slugify(value) }))
  }

  function setSlug(value: string) {
    setSlugEdited(true)
    set('slug', value)
  }

  /** Shows field errors and opens the first step that has one. */
  function showErrors(errors: FieldErrors) {
    setFieldErrors(errors)
    const target = firstErrorStep(errors)
    if (target !== null) setStep(target)
  }

  /** Shows a failed request at its fields. Returns true when the error was field-level. */
  function applyError(error: unknown): boolean {
    if (isApiError(error) && error.code === 'validation_failed') {
      const mapped = mapFieldErrors(validationFields(error.details), seriesFieldPaths(form))
      showErrors(mapped.byPath)
      setErrorCode(mapped.unmapped > 0 || Object.keys(mapped.byPath).length === 0 ? 'validation_failed' : null)
      return true
    }
    if (isApiError(error) && error.code === 'slug_taken') {
      showErrors({ slug: 'slug_taken' })
      setErrorCode(null)
      return true
    }
    setFieldErrors({})
    setErrorCode(isApiError(error) ? error.code : 'generic')
    return false
  }

  /** "Next": checks only the fields of this step, then moves on. */
  function goNext() {
    const errors = validateSeriesForm(toSeriesValues(form))
    const here: FieldErrors = {}
    for (const [path, code] of Object.entries(errors)) if (stepOfPath(path) === step) here[path] = code
    setFieldErrors(here)
    setErrorCode(null)
    if (Object.keys(here).length > 0) return
    setStep(STEPS[Math.min(STEPS.indexOf(step) + 1, STEPS.length - 1)])
  }

  function goBack() {
    setStep(STEPS[Math.max(STEPS.indexOf(step) - 1, 0)])
  }

  function runPreview() {
    setCreated(null)
    setPreview(null)
    const values = toSeriesValues(form)
    const errors = validateSeriesForm(values)
    if (hasFieldErrors(errors)) {
      showErrors(errors)
      setErrorCode(null)
      return
    }
    setFieldErrors({})
    setErrorCode(null)
    setStep('review')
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

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (step === 'review') runPreview()
    else goNext()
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

  const field = (
    path: string,
    label: MessageKey,
    key: 'location' | 'timezone' | 'start_date' | 'start_time' | 'count' | 'until' | 'interval',
    type: TextFieldProps['type'] = 'text',
    placeholder?: string,
    hint?: string,
  ) => (
    <TextField
      base={base}
      path={path}
      label={t(label)}
      value={form[key]}
      onChange={(value) => set(key, value)}
      errors={fieldErrors}
      type={type}
      placeholder={placeholder}
      hint={hint}
      inputClassName={type === 'text' ? '' : 'font-mono'}
    />
  )

  const groupError = (path: string) => <FieldErrorText id={domId(base, path) + '-error'} code={fieldErrors[path]} />

  const stepIndex = STEPS.indexOf(step)
  const panel = (id: StepId) => (step === id ? 'flex flex-col gap-5' : 'hidden')
  const summary = scheduleSummary(form)
  const total = agendaTotal(form)
  const endTime = total > 0 ? addToTime(form.start_time, total) : null
  const advancedHasError = fieldErrors.timezone !== undefined || fieldErrors['recurrence.interval'] !== undefined
  const minHasError = form.agenda.some((_, index) => fieldErrors[`agenda[${index}].min_minutes`] !== undefined)
  const busy = previewMutation.isPending || confirmMutation.isPending

  return (
    <div className="flex flex-col gap-4">
      <form
        noValidate
        onSubmit={onSubmit}
        className="flex flex-col gap-5 rounded-md border border-line bg-panel p-4 sm:p-5"
        aria-label={t('series_panel.create_heading')}
      >
        <div className="flex flex-col gap-1">
          <h4 className="font-display text-base font-semibold">{t('series_panel.create_heading')}</h4>
          <p className="text-sm text-fg-muted">
            {t('series_panel.step_of', { n: stepIndex + 1, total: STEPS.length, name: t(STEP_LABEL[step]) })}
          </p>
        </div>

        <ol aria-label={t('series_panel.steps_label')} className="flex items-center gap-1 sm:gap-2">
          {STEPS.map((id, index) => {
            const done = index < stepIndex
            const current = id === step
            return (
              <li key={id} className="flex min-w-0 flex-1 items-center gap-1 last:flex-none sm:gap-2">
                <button
                  type="button"
                  onClick={() => setStep(id)}
                  aria-current={current ? 'step' : undefined}
                  className="flex min-h-11 min-w-11 items-center gap-2 rounded-sm px-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      current || done ? 'bg-accent text-on-accent' : 'border border-line-strong text-fg-muted'
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span className={`sr-only sm:not-sr-only ${current ? 'font-medium text-fg' : 'text-fg-muted'}`}>
                    {t(STEP_LABEL[id])}
                  </span>
                </button>
                {index < STEPS.length - 1 && (
                  <span aria-hidden="true" className={`h-px min-w-3 flex-1 ${done ? 'bg-accent' : 'bg-line'}`} />
                )}
              </li>
            )
          })}
        </ol>

        {/* Every step stays mounted (only hidden), so typed values and errors survive switching steps. */}
        <div className={panel('info')}>
          <TextField
            base={base}
            path="title"
            label={t('series_panel.field_title')}
            value={form.title}
            onChange={setTitle}
            errors={fieldErrors}
          />
          <TextField
            base={base}
            path="slug"
            label={t('series_panel.field_slug')}
            value={form.slug}
            onChange={setSlug}
            errors={fieldErrors}
            placeholder="my-series"
            hint={t('series_panel.slug_hint', { path: `/${ctx.crew}/e/${form.slug.trim() || '…'}` })}
            inputClassName="font-mono"
          />
          {field('location', 'series_panel.field_location', 'location')}
        </div>

        <div className={panel('schedule')}>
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
              aria-describedby={
                fieldErrors['recurrence.freq'] !== undefined ? domId(base, 'recurrence.freq') + '-error' : undefined
              }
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

          {form.freq === 'weekly' && (
            <fieldset
              className="flex flex-col gap-2"
              aria-invalid={fieldErrors['recurrence.weekdays'] !== undefined ? true : undefined}
              aria-describedby={
                fieldErrors['recurrence.weekdays'] !== undefined ? domId(base, 'recurrence.weekdays') + '-error' : undefined
              }
            >
              <legend className="mb-1 text-sm font-medium">{t('series_panel.field_weekdays')}</legend>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((day) => (
                  <label key={day} className={CHIP_CLASS}>
                    <input
                      type="checkbox"
                      className="sr-only"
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field('recurrence.start_date', 'series_panel.field_start_date', 'start_date', 'date')}
            {field('start_time', 'series_panel.field_start_time', 'start_time', 'time')}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('series_panel.field_end')}</legend>
            <div className="flex flex-wrap gap-2">
              {(['count', 'until'] as const).map((mode) => (
                <label key={mode} className={CHIP_CLASS}>
                  <input
                    type="radio"
                    className="sr-only"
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

          <p aria-live="polite" data-summary="schedule" className="rounded-md border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-fg">
            {summary ?? <span className="text-fg-muted">{t('series_panel.summary_empty')}</span>}
          </p>
          {groupError('recurrence')}

          <details open={advancedOpen || advancedHasError} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)} className="group">
            <summary className={SUMMARY_CLASS}>
              <span aria-hidden="true" className="transition-transform group-open:rotate-90">
                ▸
              </span>
              {t('series_panel.advanced')}
              <span className="font-mono text-xs">{form.timezone.trim() || '—'}</span>
            </summary>
            <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {field('recurrence.interval', 'series_panel.field_interval', 'interval', 'number')}
              {field('timezone', 'series_panel.field_timezone', 'timezone', 'text', 'Asia/Makassar')}
            </div>
          </details>
        </div>

        <div className={panel('agenda')}>
          <div className="flex flex-col gap-2">
            <div aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)_7rem_2.75rem] gap-2 px-1 text-xs font-medium text-fg-muted">
              <span>{t('series_panel.agenda_title')}</span>
              <span>{t('series_panel.agenda_minutes')}</span>
              <span />
            </div>
            {form.agenda.map((row, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_7rem_2.75rem] items-start gap-2">
                {(['title', 'minutes'] as const).map((key) => (
                  <TextField
                    key={key}
                    base={base}
                    path={`agenda[${index}].${key}`}
                    label={`${t(`series_panel.agenda_${key}` as MessageKey)} ${index + 1}`}
                    labelClassName="sr-only"
                    value={row[key]}
                    type={key === 'title' ? 'text' : 'number'}
                    inputClassName={key === 'title' ? '' : 'font-mono'}
                    errors={fieldErrors}
                    onChange={(value) =>
                      update((prev) => ({
                        ...prev,
                        agenda: prev.agenda.map((r, i) => (i === index ? { ...r, [key]: value } : r)),
                      }))
                    }
                  />
                ))}
                {form.agenda.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`${t('series_panel.agenda_remove')} ${index + 1}`}
                    title={t('series_panel.agenda_remove')}
                    className={ICON_BUTTON_CLASS}
                    onClick={() => update((prev) => ({ ...prev, agenda: prev.agenda.filter((_, i) => i !== index) }))}
                  >
                    <Icon name="close" />
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className={TEXT_BUTTON_CLASS}
                onClick={() => update((prev) => ({ ...prev, agenda: [...prev.agenda, { ...EMPTY_AGENDA_ROW }] }))}
              >
                <span aria-hidden="true">+</span>
                {t('series_panel.agenda_add')}
              </button>
              {total > 0 && (
                <p className="text-sm text-fg-secondary">
                  {endTime !== null
                    ? t('series_panel.agenda_total_end', { minutes: total, time: endTime })
                    : t('series_panel.agenda_total', { minutes: total })}
                </p>
              )}
            </div>
            {groupError('agenda')}
          </div>

          <details open={minOpen || minHasError} onToggle={(event) => setMinOpen(event.currentTarget.open)} className="group">
            <summary className={SUMMARY_CLASS}>
              <span aria-hidden="true" className="transition-transform group-open:rotate-90">
                ▸
              </span>
              {t('series_panel.agenda_min_heading')}
            </summary>
            <div className="mt-2 flex flex-col gap-3">
              <p className="text-sm text-fg-muted">{t('series_panel.agenda_min_hint')}</p>
              {form.agenda.map((row, index) => (
                <TextField
                  key={index}
                  base={base}
                  path={`agenda[${index}].min_minutes`}
                  label={t('series_panel.agenda_min_for', {
                    name: row.title.trim() || t('series_panel.agenda_item', { n: index + 1 }),
                  })}
                  value={row.min_minutes}
                  type="number"
                  inputClassName="font-mono sm:w-40"
                  errors={fieldErrors}
                  onChange={(value) =>
                    update((prev) => ({
                      ...prev,
                      agenda: prev.agenda.map((r, i) => (i === index ? { ...r, min_minutes: value } : r)),
                    }))
                  }
                />
              ))}
            </div>
          </details>

          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <p className="text-sm font-medium">{t('series_panel.reminders_heading')}</p>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.useDefaultReminders}
                onChange={(event) => set('useDefaultReminders', event.target.checked)}
              />
              {t('series_panel.reminders_default')}
            </label>
            {!form.useDefaultReminders && (
              <>
                {form.reminders.length === 0 && (
                  <p className="text-sm text-fg-secondary">{t('series_panel.reminders_none')}</p>
                )}
                {form.reminders.map((row, index) => (
                  <div key={index} className="grid grid-cols-[minmax(0,1fr)_7rem_2.75rem] items-start gap-2">
                    {(['template', 'before_minutes'] as const).map((key) => (
                      <TextField
                        key={key}
                        base={base}
                        path={`reminders[${index}].${key}`}
                        label={`${t(`series_panel.reminder_${key}` as MessageKey)} ${index + 1}`}
                        labelClassName="text-xs text-fg-muted"
                        value={row[key]}
                        type={key === 'template' ? 'text' : 'number'}
                        placeholder={key === 'template' ? 'reminder_day_before' : undefined}
                        inputClassName="font-mono"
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
                      aria-label={`${t('series_panel.reminder_remove')} ${index + 1}`}
                      title={t('series_panel.reminder_remove')}
                      className={`${ICON_BUTTON_CLASS} mt-5`}
                      onClick={() =>
                        update((prev) => ({ ...prev, reminders: prev.reminders.filter((_, i) => i !== index) }))
                      }
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className={TEXT_BUTTON_CLASS}
                  onClick={() =>
                    update((prev) => ({ ...prev, reminders: [...prev.reminders, { ...EMPTY_REMINDER_ROW }] }))
                  }
                >
                  <span aria-hidden="true">+</span>
                  {t('series_panel.reminder_add')}
                </button>
                {groupError('reminders')}
              </>
            )}
          </div>
        </div>

        <div className={panel('review')}>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-y-3">
            <dt className="text-fg-muted">{t('series_panel.field_title')}</dt>
            <dd className="mb-2 break-words text-fg sm:mb-0">{form.title.trim() || '—'}</dd>
            <dt className="text-fg-muted">{t('series_panel.field_slug')}</dt>
            <dd className="mb-2 font-mono break-all text-fg sm:mb-0">{form.slug.trim() || '—'}</dd>
            <dt className="text-fg-muted">{t('series_panel.field_location')}</dt>
            <dd className="mb-2 break-words text-fg sm:mb-0">{form.location.trim() || '—'}</dd>
            <dt className="text-fg-muted">{t('series_panel.recurrence_heading')}</dt>
            <dd className="mb-2 text-fg sm:mb-0">{summary ?? '—'}</dd>
            <dt className="text-fg-muted">{t('series_panel.agenda_heading')}</dt>
            <dd className="mb-2 text-fg sm:mb-0">
              {t('series_panel.review_agenda', { count: form.agenda.length, minutes: total })}
            </dd>
            <dt className="text-fg-muted">{t('series_panel.reminders_heading')}</dt>
            <dd className="text-fg">
              {form.useDefaultReminders
                ? t('series_panel.reminders_default')
                : t('series_panel.review_reminders', { count: form.reminders.length })}
            </dd>
          </dl>
          <p className="text-sm text-fg-muted">{t('series_panel.review_hint')}</p>
        </div>

        {errorCode !== null && <ErrorState code={errorCode} />}

        <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
          <button
            type="button"
            onClick={goBack}
            disabled={stepIndex === 0}
            className={`${TEXT_BUTTON_CLASS} text-fg-secondary ${stepIndex === 0 ? 'invisible' : ''}`}
          >
            <span aria-hidden="true">←</span>
            {t('series_panel.back')}
          </button>
          <button type="submit" disabled={busy} className={`${PRIMARY_BUTTON_CLASS} ${step === 'review' ? 'hidden' : ''}`}>
            {t('series_panel.next')}
          </button>
          <button
            type="button"
            onClick={runPreview}
            disabled={busy}
            className={`${PRIMARY_BUTTON_CLASS} ${step === 'review' ? '' : 'hidden'}`}
          >
            {t(previewMutation.isPending ? 'series_panel.preview_pending' : 'series_panel.preview_submit')}
          </button>
        </div>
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
        <p role="status" className="rounded-md border border-success/40 bg-success/10 p-3 text-base text-success">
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
      <p role="status" className="rounded-md bg-warning/10 p-3 text-warning">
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
                <span className="text-sm text-fg-secondary">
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
      <form
        noValidate
        onSubmit={submitPreview}
        className="flex flex-col gap-4 rounded-md border border-line bg-panel p-4 sm:p-5"
        aria-label={t('series_panel.exception_heading')}
      >
        <div className="flex flex-col gap-1">
          <h4 className="font-display text-base font-semibold">{t('series_panel.exception_heading')}</h4>
          <p className="text-sm text-fg-muted">{t('series_panel.exception_hint')}</p>
        </div>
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
          <legend className="mb-1 text-sm font-medium">{t('series_panel.exception_action')}</legend>
          <div className="flex flex-wrap gap-2">
            {(['skip', 'move'] as const).map((action) => (
              <label key={action} className={CHIP_CLASS}>
                <input
                  type="radio"
                  className="sr-only"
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
          <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 p-3 text-base text-danger">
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
        <p role="status" className="rounded-md border border-success/40 bg-success/10 p-3 text-base text-success">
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
      <p role="status" className="rounded-md bg-warning/10 p-3 text-warning">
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
          <blockquote className="border-l-4 border-line pl-3">{notice.text}</blockquote>
        ) : (
          <p>{t('series_panel.no_notice')}</p>
        )}
      </div>
    </div>
  )
}
