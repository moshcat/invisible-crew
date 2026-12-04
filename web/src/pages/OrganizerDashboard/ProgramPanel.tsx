import { useId, useState, type ChangeEvent, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import ConfirmStep from '../../components/ConfirmStep.tsx'
import {
  formatDate,
  formatDateTime,
  formatNumber,
  t,
  translateApiError,
  translateError,
  useLocale,
  type MessageKey,
} from '../../i18n/index.ts'
import { KNOWN_FIELD_ERROR_CODES, mapFieldErrors, validationFields } from '../../lib/validation/mapFieldErrors.ts'
import { isValidTimezone } from '../../lib/validation/seriesValidation.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { postProgramConfirm, postProgramCorrection, uploadProgram } from '../../lib/api/contractApi.ts'
import type { Program, ProgramConfirmResponse } from '../../lib/api/contractTypes.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import { organizerMeta } from '../../lib/auth/organizerAuth.ts'
import { fileNameAtPartIndex, PROGRAM_FILE_ACCEPT, validateProgramFiles } from '../../lib/validation/programUpload.ts'
import { phaseWarningIndexes, sessionWarningIndexes, warningMessageKey } from './programWarnings.ts'

type ProgramPanelProps = {
  /** Program slug from the route; prefills the upload form's `slug` field. */
  slug: string
}

/** A translated message plus, for file errors, the name of the offending file. */
type Notice = {
  text: string
  fileName?: string | null
}

const CORRECTION_MAX_LENGTH = 2000

const FILE_ERROR_CODES = ['file_required', 'too_many_files', 'file_type_unsupported', 'file_too_large']

const INPUT_CLASS =
  'min-h-11 w-full rounded-md border border-line-strong bg-panel px-3 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-focus'

const BUTTON_CLASS =
  'min-h-11 min-w-11 self-start rounded-md border-2 border-fg bg-panel px-4 text-base font-semibold text-fg hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

const UPLOAD_FIELDS = ['slug', 'title', 'timezone'] as const
type UploadField = (typeof UPLOAD_FIELDS)[number]

/** Indonesian zones first, then every IANA zone the browser knows (for the datalist). */
const TIMEZONE_SUGGESTIONS: readonly string[] = (() => {
  const first = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']
  let all: string[] = []
  try {
    all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  } catch {
    all = []
  }
  return [...first, ...all.filter((zone) => !first.includes(zone))]
})()

function uploadFieldMessage(field: UploadField, code: string): string {
  if (field === 'timezone' && code === 'invalid') return t('program_panel.timezone_invalid')
  const known = KNOWN_FIELD_ERROR_CODES.includes(code) ? code : 'generic'
  return t(`field_errors.${known}` as MessageKey)
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (message === undefined) return null
  return (
    <p id={id} className="text-sm text-danger">
      {message}
    </p>
  )
}

function details(error: unknown): Record<string, unknown> {
  if (!isApiError(error)) return {}
  const value = error.details
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function sessionCount(program: Program): number {
  return program.phases.reduce((sum, phase) => sum + phase.sessions.length, 0)
}

/**
 * Program_Panel (Requirement 13): upload plans, review the draft and its
 * warnings, correct it in free text, and confirm only the revision on screen.
 * The draft lives in component state; the Contract has no endpoint to read it back.
 */
export default function ProgramPanel({ slug }: ProgramPanelProps) {
  useLocale()
  const ctx = useApiContext()
  const queryClient = useQueryClient()
  const meta = organizerMeta(ctx.crew)
  const ids = useId()

  // Upload form
  const [files, setFiles] = useState<File[]>([])
  const [slugInput, setSlugInput] = useState(slug)
  const [titleInput, setTitleInput] = useState('')
  const [timezoneInput, setTimezoneInput] = useState('')
  const [uploadNotice, setUploadNotice] = useState<Notice | null>(null)
  /** Translated error under each upload field, from client checks or `validation_failed` / `slug_taken`. */
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<UploadField, string>>>({})

  // Draft and correction
  const [draft, setDraft] = useState<Program | null>(null)
  const [correction, setCorrection] = useState('')
  const [correctionNotice, setCorrectionNotice] = useState<Notice | null>(null)

  // Confirm
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmNotice, setConfirmNotice] = useState<Notice | null>(null)
  const [confirmed, setConfirmed] = useState<ProgramConfirmResponse | null>(null)
  const [alreadyConfirmed, setAlreadyConfirmed] = useState(false)

  const upload = useMutation({
    mutationFn: (request: { slug: string; title?: string; timezone?: string; files: File[] }) =>
      uploadProgram(ctx, request),
    meta,
    onSuccess: (program) => {
      setDraft(program)
      setUploadNotice(null)
      setCorrectionNotice(null)
      setConfirmNotice(null)
      setConfirmOpen(false)
    },
    onError: (error, request) => {
      if (isApiError(error) && error.code === 'slug_taken') {
        setFieldErrors({ slug: translateError('slug_taken') })
        setUploadNotice(null)
        return
      }
      if (isApiError(error) && error.code === 'validation_failed') {
        const mapped = mapFieldErrors(validationFields(error.details), UPLOAD_FIELDS)
        const next: Partial<Record<UploadField, string>> = {}
        for (const field of UPLOAD_FIELDS) {
          const code = mapped.byPath[field]
          if (code !== undefined) next[field] = uploadFieldMessage(field, code)
        }
        setFieldErrors(next)
        // Only fall back to the page-level message for errors no field shows.
        setUploadNotice(mapped.unmapped > 0 || Object.keys(next).length === 0 ? requestNotice(error, request.files) : null)
        return
      }
      setUploadNotice(requestNotice(error, request.files))
    },
  })

  const correct = useMutation({
    mutationFn: (request: { slug: string; correction: string }) =>
      postProgramCorrection(ctx, request.slug, { correction: request.correction }),
    meta,
    onSuccess: (program) => {
      setDraft(program)
      setCorrection('')
      setCorrectionNotice(null)
      setConfirmNotice(null)
    },
    onError: (error) => {
      // The current draft and the entered text stay as they are (Requirement 13.17).
      setCorrectionNotice(requestNotice(error))
    },
  })

  const confirm = useMutation({
    mutationFn: (request: { slug: string; revision: number }) =>
      postProgramConfirm(ctx, request.slug, { revision: request.revision }),
    meta,
    onSuccess: (response) => {
      setConfirmed(response)
      setConfirmOpen(false)
      setConfirmNotice(null)
      setDraft((current) => (current === null ? current : { ...current, status: 'confirmed', revision: response.revision }))
      void queryClient.invalidateQueries({ queryKey: [ctx.crew, 'events', response.slug] })
      void queryClient.invalidateQueries({ queryKey: [ctx.crew, 'programs', response.slug] })
    },
    onError: (error) => {
      setConfirmOpen(false)
      if (isApiError(error) && error.code === 'revision_mismatch') {
        const current = details(error).current_revision
        setConfirmNotice({
          text: `${translateError('revision_mismatch')} ${t('program_panel.revision_changed', {
            current_revision: typeof current === 'number' ? current : '?',
          })}`,
        })
        return
      }
      setConfirmNotice(requestNotice(error))
    },
  })

  function requestNotice(error: unknown, sentFiles?: readonly File[]): Notice {
    if (isApiError(error) && error.code === 'program_already_confirmed') setAlreadyConfirmed(true)
    if (isApiError(error) && FILE_ERROR_CODES.includes(error.code)) {
      const fileName = sentFiles === undefined ? null : fileNameAtPartIndex(sentFiles, details(error).part_index)
      return { text: translateError(error.code), fileName }
    }
    return { text: translateApiError(error) }
  }

  function onFilesChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? [])
    setFiles(selected)
    const result = validateProgramFiles(selected)
    setUploadNotice(
      result.ok || selected.length === 0
        ? null
        : {
            text: translateError(result.error.code),
            fileName: 'fileName' in result.error ? result.error.fileName : null,
          },
    )
  }

  function onUploadSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (upload.isPending) return
    const result = validateProgramFiles(files)
    if (!result.ok) {
      setUploadNotice({
        text: translateError(result.error.code),
        fileName: 'fileName' in result.error ? result.error.fileName : null,
      })
      return
    }
    const programSlug = slugInput.trim()
    if (programSlug === '') {
      setUploadNotice({ text: t('program_panel.slug_required') })
      return
    }
    const title = titleInput.trim()
    const timezone = timezoneInput.trim()
    if (timezone !== '' && !isValidTimezone(timezone)) {
      setFieldErrors({ timezone: uploadFieldMessage('timezone', 'invalid') })
      setUploadNotice(null)
      return
    }
    setFieldErrors({})
    setUploadNotice(null)
    upload.mutate({
      slug: programSlug,
      title: title === '' ? undefined : title,
      timezone: timezone === '' ? undefined : timezone,
      files: [...files],
    })
  }

  const correctionValid = correction.trim().length >= 1 && correction.length <= CORRECTION_MAX_LENGTH

  function onCorrectionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draft === null || correct.isPending) return
    if (!correctionValid) {
      setCorrectionNotice({ text: t('program_panel.correction_invalid', { max: CORRECTION_MAX_LENGTH }) })
      return
    }
    setCorrectionNotice(null)
    correct.mutate({ slug: draft.slug, correction })
  }

  function onConfirmYes() {
    if (draft === null || confirm.isPending) return
    // The revision shown on screen at the moment of the tap (Requirement 13.13).
    confirm.mutate({ slug: draft.slug, revision: draft.revision })
  }

  const isConfirmed = confirmed !== null || alreadyConfirmed || draft?.status === 'confirmed'

  return (
    <section aria-labelledby={`${ids}-heading`} data-panel="program" className="flex flex-col gap-6">
      <h3 id={`${ids}-heading`} className="text-lg font-semibold">
        {t('program_panel.heading')}
      </h3>

      {!isConfirmed && (
        <form onSubmit={onUploadSubmit} noValidate className="flex flex-col gap-4" aria-labelledby={`${ids}-upload`}>
          <h4 id={`${ids}-upload`} className="text-base font-semibold">
            {t('program_panel.upload_heading')}
          </h4>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-files`} className="font-medium">
              {t('program_panel.files_label')}
            </label>
            <input
              id={`${ids}-files`}
              type="file"
              multiple
              accept={PROGRAM_FILE_ACCEPT}
              onChange={onFilesChange}
              aria-describedby={`${ids}-files-hint`}
              className="min-h-11 text-base"
            />
            <p id={`${ids}-files-hint`} className="text-sm text-fg-secondary">
              {t('program_panel.files_hint')}
            </p>
            {files.length > 0 && (
              <ol className="list-decimal pl-6 text-sm">
                {files.map((file, index) => (
                  <li key={`${index}-${file.name}`}>{file.name}</li>
                ))}
              </ol>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-slug`} className="font-medium">
              {t('program_panel.slug_label')}
            </label>
            <input
              id={`${ids}-slug`}
              type="text"
              required
              value={slugInput}
              onChange={(event) => {
                setSlugInput(event.target.value)
                setFieldErrors(({ slug: _slug, ...rest }) => rest)
              }}
              aria-invalid={fieldErrors.slug !== undefined}
              aria-describedby={fieldErrors.slug !== undefined ? `${ids}-slug-error` : undefined}
              className={`${INPUT_CLASS} font-mono`}
            />
            <FieldError id={`${ids}-slug-error`} message={fieldErrors.slug} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-title`} className="font-medium">
              {t('program_panel.title_label')}
            </label>
            <input
              id={`${ids}-title`}
              type="text"
              value={titleInput}
              onChange={(event) => {
                setTitleInput(event.target.value)
                setFieldErrors(({ title: _title, ...rest }) => rest)
              }}
              aria-invalid={fieldErrors.title !== undefined}
              aria-describedby={fieldErrors.title !== undefined ? `${ids}-title-error` : undefined}
              className={INPUT_CLASS}
            />
            <FieldError id={`${ids}-title-error`} message={fieldErrors.title} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-timezone`} className="font-medium">
              {t('program_panel.timezone_label')}
            </label>
            <input
              id={`${ids}-timezone`}
              type="text"
              placeholder="Asia/Makassar"
              list={`${ids}-timezones`}
              autoComplete="off"
              spellCheck={false}
              value={timezoneInput}
              onChange={(event) => {
                setTimezoneInput(event.target.value)
                setFieldErrors(({ timezone: _timezone, ...rest }) => rest)
              }}
              aria-invalid={fieldErrors.timezone !== undefined}
              aria-describedby={`${ids}-timezone-hint${fieldErrors.timezone !== undefined ? ` ${ids}-timezone-error` : ''}`}
              className={`${INPUT_CLASS} font-mono`}
            />
            <datalist id={`${ids}-timezones`}>
              {TIMEZONE_SUGGESTIONS.map((zone) => (
                <option key={zone} value={zone} />
              ))}
            </datalist>
            <p id={`${ids}-timezone-hint`} className="text-sm text-fg-muted">
              {t('program_panel.timezone_hint')}
            </p>
            <FieldError id={`${ids}-timezone-error`} message={fieldErrors.timezone} />
          </div>
          {uploadNotice !== null && <NoticeBox notice={uploadNotice} />}
          {upload.isPending && (
            <p role="status" aria-live="polite" className="text-base text-fg-secondary">
              {t('program_panel.uploading')}
            </p>
          )}
          <button type="submit" disabled={upload.isPending} className={BUTTON_CLASS}>
            {t('program_panel.upload_submit')}
          </button>
        </form>
      )}

      {draft !== null && <DraftView draft={draft} />}

      {confirmed !== null && (
        <p role="status" className="rounded-md border border-success/40 bg-success/10 p-4 text-base text-success">
          {t('program_panel.confirmed_success', { count: formatNumber(confirmed.reminders_scheduled) })}
        </p>
      )}
      {confirmed === null && isConfirmed && (
        <p role="status" className="text-base text-fg">
          {t('program_panel.confirmed_note')}
        </p>
      )}

      {draft !== null && !isConfirmed && (
        <form onSubmit={onCorrectionSubmit} noValidate className="flex flex-col gap-2">
          <label htmlFor={`${ids}-correction`} className="font-medium">
            {t('program_panel.correction_label')}
          </label>
          <textarea
            id={`${ids}-correction`}
            value={correction}
            maxLength={CORRECTION_MAX_LENGTH}
            rows={4}
            onChange={(event) => setCorrection(event.target.value)}
            aria-describedby={`${ids}-correction-hint`}
            className="w-full rounded-md border border-line-strong bg-panel p-3 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <p id={`${ids}-correction-hint`} className="text-sm text-fg-secondary">
            {t('program_panel.correction_count', {
              count: correction.length,
              max: CORRECTION_MAX_LENGTH,
            })}
          </p>
          {correctionNotice !== null && <NoticeBox notice={correctionNotice} />}
          {correct.isPending && (
            <p role="status" aria-live="polite" className="text-base text-fg-secondary">
              {t('program_panel.correction_pending')}
            </p>
          )}
          <button type="submit" disabled={correct.isPending || confirmOpen} className={BUTTON_CLASS}>
            {t('program_panel.correction_submit')}
          </button>
        </form>
      )}

      {confirmNotice !== null && <NoticeBox notice={confirmNotice} />}

      {draft !== null && !isConfirmed && !confirmOpen && (
        <button
          type="button"
          onClick={() => {
            setConfirmNotice(null)
            setConfirmOpen(true)
          }}
          disabled={correct.isPending}
          className={BUTTON_CLASS}
        >
          {t('program_panel.confirm_button')}
        </button>
      )}

      {draft !== null && !isConfirmed && confirmOpen && (
        <ConfirmStep
          titleKey="program_panel.confirm_title"
          confirmLabelKey="program_panel.confirm_yes"
          onConfirm={onConfirmYes}
          onCancel={() => setConfirmOpen(false)}
          pending={confirm.isPending}
        >
          <div className="flex flex-col gap-2">
            <p>{t('program_panel.confirm_revision', { revision: draft.revision })}</p>
            <p>{t('program_panel.confirm_sessions', { count: formatNumber(sessionCount(draft)) })}</p>
            {draft.warnings.length === 0 ? (
              <p>{t('program_panel.confirm_no_warnings')}</p>
            ) : (
              <div>
                <p>{t('program_panel.confirm_warnings')}</p>
                <ul className="list-disc pl-6">
                  {draft.warnings.map((warning, index) => (
                    <li key={`${index}-${warning.code}-${warning.path}`}>
                      {t(warningMessageKey(warning.code))} <code className="text-sm">{warning.path}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p>{t('program_panel.confirm_reminders')}</p>
          </div>
        </ConfirmStep>
      )}
    </section>
  )
}

function NoticeBox({ notice }: { notice: Notice }) {
  return (
    <div role="alert" className="rounded-md border border-danger/30 bg-danger/10 p-4 text-base text-danger">
      <p>{notice.text}</p>
      {notice.fileName != null && notice.fileName !== '' && (
        <p>{t('program_panel.error_file', { name: notice.fileName })}</p>
      )}
    </div>
  )
}

const HIGHLIGHT_CLASS = 'border-warning/60 bg-warning/10'

function DraftView({ draft }: { draft: Program }) {
  const ids = useId()
  const warningId = (index: number) => `${ids}-warning-${index}`
  const describedBy = (indexes: number[]) => (indexes.length > 0 ? indexes.map(warningId).join(' ') : undefined)

  return (
    <section aria-labelledby={`${ids}-draft`} data-revision={draft.revision} className="flex flex-col gap-4">
      <h4 id={`${ids}-draft`} className="text-base font-semibold">
        {t('program_panel.draft_heading')}
      </h4>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-base">
        <dt className="font-medium">{t('program_panel.draft_title')}</dt>
        <dd>{draft.title}</dd>
        <dt className="font-medium">{t('program_panel.draft_timezone')}</dt>
        <dd>{draft.timezone}</dd>
        <dt className="font-medium">{t('program_panel.draft_revision')}</dt>
        <dd data-testid="program-revision">{draft.revision}</dd>
        <dt className="font-medium">{t('program_panel.draft_status')}</dt>
        <dd>{t(draft.status === 'confirmed' ? 'program_panel.status_confirmed' : 'program_panel.status_draft')}</dd>
      </dl>

      <div className="flex flex-col gap-2">
        <h5 className="font-semibold">{t('program_panel.warnings_heading')}</h5>
        {draft.warnings.length === 0 ? (
          <p className="text-base">{t('program_panel.no_warnings')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {draft.warnings.map((warning, index) => (
              <li
                key={`${index}-${warning.code}-${warning.path}`}
                id={warningId(index)}
                data-warning-code={warning.code}
                className={`rounded-md border p-3 ${HIGHLIGHT_CLASS}`}
              >
                <p>{t(warningMessageKey(warning.code))}</p>
                <p className="text-sm text-fg-secondary">
                  {t('program_panel.warning_path', { path: warning.path })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ol className="flex flex-col gap-4">
        {draft.phases.map((phase, phaseIndex) => {
          const phaseWarnings = phaseWarningIndexes(draft.warnings, phaseIndex)
          const phaseFlagged = phaseWarnings.length > 0
          return (
            <li
              key={`${phaseIndex}-${phase.id}`}
              data-phase-index={phaseIndex}
              data-highlighted={phaseFlagged ? 'true' : undefined}
              aria-describedby={describedBy(phaseWarnings)}
              className={`flex flex-col gap-2 rounded-md border p-3 ${phaseFlagged ? HIGHLIGHT_CLASS : 'border-line'}`}
            >
              <p className="font-semibold">{phase.title}</p>
              <p className="text-sm">
                {t('program_panel.phase_dates', {
                  start: formatDate(phase.start_date, draft.timezone),
                  end: formatDate(phase.end_date, draft.timezone),
                })}
              </p>
              {phaseFlagged && <p className="text-sm font-medium text-warning">{t('program_panel.warning_flag')}</p>}
              {phase.sessions.length === 0 ? (
                <p className="text-sm">{t('program_panel.no_sessions')}</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {phase.sessions.map((session, sessionIndex) => {
                    const sessionWarnings = sessionWarningIndexes(draft.warnings, phaseIndex, sessionIndex)
                    const flagged = sessionWarnings.length > 0
                    return (
                      <li
                        key={`${sessionIndex}-${session.id}`}
                        data-session-index={sessionIndex}
                        data-highlighted={flagged ? 'true' : undefined}
                        aria-describedby={describedBy(sessionWarnings)}
                        className={`rounded-md border p-2 ${flagged ? HIGHLIGHT_CLASS : 'border-line'}`}
                      >
                        <p className="font-medium">{session.title}</p>
                        <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                          <dt>{t('program_panel.session_start')}</dt>
                          <dd>{formatDateTime(session.start, draft.timezone)}</dd>
                          <dt>{t('program_panel.session_end')}</dt>
                          <dd>{formatDateTime(session.end, draft.timezone)}</dd>
                          <dt>{t('program_panel.session_min_minutes')}</dt>
                          <dd>{session.min_minutes}</dd>
                          <dt>{t('program_panel.session_location')}</dt>
                          <dd>{session.location}</dd>
                        </dl>
                        {flagged && (
                          <p className="text-sm font-medium text-warning">{t('program_panel.warning_flag')}</p>
                        )}
                      </li>
                    )
                  })}
                </ol>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
