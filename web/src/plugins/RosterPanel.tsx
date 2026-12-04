import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import ConfirmStep from '../components/ConfirmStep.tsx'
import ErrorState from '../components/ErrorState.tsx'
import Icon from '../components/Icon.tsx'
import LoadingState from '../components/LoadingState.tsx'
import { t, useLocale, type MessageKey } from '../i18n/index.ts'
import { isApiError } from '../lib/api/apiClient.ts'
import { postRoster, postRosterSwap } from '../lib/api/contractApi.ts'
import type { RosterMember } from '../lib/api/contractTypes.ts'
import { useApiContext } from '../lib/crew/crewContext.ts'
import { KNOWN_FIELD_ERROR_CODES, mapFieldErrors, validationFields } from '../lib/validation/mapFieldErrors.ts'
import { organizerMeta } from '../lib/auth/organizerAuth.ts'
import { SLUG_PATTERN } from '../lib/validation/seriesValidation.ts'
import { rosterQueryKey, seriesQueryKey, useRoster } from '../lib/hooks/useSeries.ts'

export const ROSTER_MAX_MEMBERS = 100
export const ROSTER_MAX_NAME = 80
export const ROSTER_MAX_DATES = 366

/** A member in the edit form. `unavailable` is the raw text (dates separated by commas or spaces). */
export type RosterDraftMember = { id: string; name: string; unavailable: string }

export type RosterValidation = {
  valid: boolean
  /** Field path (`members`, `members.0.id`, `members.0.name`, `members.0.unavailable`) -> field error code. */
  errors: Record<string, string>
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Splits the dates text into trimmed, non-empty tokens. */
export function parseDates(text: string): string[] {
  return text.split(/[\s,;]+/).filter((token) => token !== '')
}

function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false
  const ms = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value
}

/**
 * Pure roster form validation (Requirements 14.5, 14.6): ids match the slug
 * format and are unique, names are 1 to 80 characters, 1 to 100 members, and
 * at most 366 unique dates per member.
 */
export function validateRoster(
  members: ReadonlyArray<{ id: string; name: string; unavailable: string | readonly string[] }>,
): RosterValidation {
  const errors: Record<string, string> = {}
  if (members.length < 1) errors.members = 'too_short'
  else if (members.length > ROSTER_MAX_MEMBERS) errors.members = 'too_long'
  const seen = new Set<string>()
  members.forEach((member, index) => {
    if (member.id === '') errors[`members.${index}.id`] = 'required'
    else if (!SLUG_PATTERN.test(member.id) || seen.has(member.id)) errors[`members.${index}.id`] = 'invalid'
    seen.add(member.id)
    if (member.name.length < 1) errors[`members.${index}.name`] = 'required'
    else if (member.name.length > ROSTER_MAX_NAME) errors[`members.${index}.name`] = 'too_long'
    const dates = typeof member.unavailable === 'string' ? parseDates(member.unavailable) : member.unavailable
    if (!dates.every(isRealDate)) errors[`members.${index}.unavailable`] = 'invalid'
    else if (new Set(dates).size > ROSTER_MAX_DATES) errors[`members.${index}.unavailable`] = 'too_long'
  })
  return { valid: Object.keys(errors).length === 0, errors }
}

function fieldMessage(code: string): string {
  const key = `field_errors.${KNOWN_FIELD_ERROR_CODES.includes(code) ? code : 'generic'}`
  return t(key as MessageKey)
}

function toDraft(members: RosterMember[]): RosterDraftMember[] {
  return members.map((m) => ({ id: m.id, name: m.name, unavailable: m.unavailable.join(', ') }))
}

const BUTTON_CLASS =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-line-strong bg-transparent px-4 text-sm font-medium text-fg hover:border-accent hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:opacity-60'
const PRIMARY_BUTTON_CLASS =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-accent bg-accent px-5 text-sm font-medium text-on-accent hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:opacity-60'
const INPUT_CLASS =
  'min-h-11 w-full min-w-0 rounded-sm border border-line bg-code px-3 text-sm text-fg focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus aria-[invalid=true]:border-danger'
/** Columns of a member row from `md:`: id | name | unavailable dates | turns | remove. */
const MEMBER_GRID = 'md:grid md:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1.3fr)_3.5rem_2.75rem] md:items-start md:gap-2'

type RosterPanelProps = {
  /** Plugin config from `crew.yaml` (`role` is optional). */
  config: Record<string, unknown>
  /** Series slug of the page. When missing, the Organizer types it. */
  slug?: string
  /**
   * Shows the member editor and the swap form. Defaults to `true`; the
   * Plugin_Registry passes `false` while the backend has no roster
   * edit/swap endpoints, which leaves a read-only view.
   */
  editable?: boolean
}

/**
 * Roster_Panel (Requirement 14.5 to 14.11). Shows members, unavailable dates,
 * assignments and counts; saves the roster and swaps two dates, each only after
 * an explicit yes in the Confirm_Step.
 */
export default function RosterPanel({ config, slug: slugProp, editable = true }: RosterPanelProps) {
  useLocale()
  const configSlug = typeof config.slug === 'string' ? config.slug : ''
  const [slugInput, setSlugInput] = useState('')
  const slug = (slugProp ?? configSlug) || slugInput.trim()
  const slugId = useId()
  return (
    <section aria-label={t('roster_panel.heading')} className="flex flex-col gap-4">
      {/* The dashboard header already shows the panel title; keep the heading for screen readers. */}
      <h2 className="sr-only">{t('roster_panel.heading')}</h2>
      {slugProp === undefined && configSlug === '' && (
        <div className="flex flex-col gap-1">
          <label htmlFor={slugId} className="font-medium">
            {t('roster_panel.slug_label')}
          </label>
          <input
            id={slugId}
            className={INPUT_CLASS}
            value={slugInput}
            onChange={(e) => setSlugInput(e.target.value)}
          />
        </div>
      )}
      {slug === '' ? (
        <p>{t('roster_panel.slug_required')}</p>
      ) : (
        <RosterBody
          key={slug}
          slug={slug}
          configRole={typeof config.role === 'string' ? config.role : ''}
          editable={editable}
        />
      )}
    </section>
  )
}

function RosterBody({ slug, configRole, editable }: { slug: string; configRole: string; editable: boolean }) {
  useLocale()
  const ctx = useApiContext()
  const queryClient = useQueryClient()
  const roster = useRoster(slug)
  const [draft, setDraft] = useState<RosterDraftMember[] | null>(null)
  const [confirmSave, setConfirmSave] = useState(false)
  const [swapA, setSwapA] = useState('')
  const [swapB, setSwapB] = useState('')
  const [confirmSwap, setConfirmSwap] = useState(false)
  const [notice, setNotice] = useState<'saved' | 'swapped' | null>(null)
  const [showErrors, setShowErrors] = useState(false)

  const data = roster.data
  const members = draft ?? (data ? toDraft(data.members) : [])
  const role = data?.role ?? configRole

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: rosterQueryKey(ctx.crew, slug) }),
      queryClient.invalidateQueries({ queryKey: seriesQueryKey(ctx.crew, slug) }),
    ])
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      postRoster(ctx, slug, {
        role,
        members: members.map((m) => ({ id: m.id, name: m.name, unavailable: [...new Set(parseDates(m.unavailable))].sort() })),
      }),
    meta: organizerMeta(ctx.crew),
    onSuccess: async () => {
      setDraft(null)
      setConfirmSave(false)
      setNotice('saved')
      await invalidate()
    },
    onError: () => setConfirmSave(false),
  })

  const swapMutation = useMutation({
    mutationFn: () => postRosterSwap(ctx, slug, { dates: [swapA, swapB] }),
    meta: organizerMeta(ctx.crew),
    onSuccess: async () => {
      setConfirmSwap(false)
      setSwapA('')
      setSwapB('')
      setNotice('swapped')
      await invalidate()
    },
    onError: () => setConfirmSwap(false),
  })

  if (roster.isPending) return <LoadingState />
  if (roster.isError) return <ErrorState error={roster.error} onRetry={() => void roster.refetch()} />
  if (!data) return null

  const validation = validateRoster(members)
  const nameOf = (id: string | null) => (id === null ? null : (data.members.find((m) => m.id === id)?.name ?? id))
  const dates = data.assignments.map((a) => a.date)

  const updateMember = (index: number, patch: Partial<RosterDraftMember>) => {
    setNotice(null)
    setDraft(members.map((m, i) => (i === index ? { ...m, ...patch } : m)))
  }

  const serverFields = (() => {
    const err = saveMutation.error
    if (!isApiError(err) || err.code !== 'validation_failed') return null
    const paths = [
      'members',
      ...members.flatMap((_, i) => [`members.${i}.id`, `members.${i}.name`, `members.${i}.unavailable`]),
    ]
    return mapFieldErrors(validationFields(err.details), paths)
  })()

  const fieldError = (path: string): string | undefined => {
    const code = (showErrors ? validation.errors[path] : undefined) ?? serverFields?.byPath[path]
    return code === undefined ? undefined : fieldMessage(code)
  }

  const memberUnavailableMessage = (error: unknown): string | null => {
    if (!isApiError(error) || error.code !== 'member_unavailable') return null
    const d = typeof error.details === 'object' && error.details !== null ? (error.details as Record<string, unknown>) : {}
    const id = typeof d.member_id === 'string' ? d.member_id : ''
    const name = data.members.find((m) => m.id === id)?.name ?? id
    return t('roster_panel.member_unavailable', { name, date: typeof d.date === 'string' ? d.date : '' })
  }

  const renderMutationError = (error: unknown, fallbackCodes: readonly string[]) => {
    if (error === null || error === undefined) return null
    const named = memberUnavailableMessage(error)
    if (named !== null) return <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 p-3 text-danger">{named}</p>
    if (isApiError(error) && error.code === 'validation_failed') {
      const unmapped = serverFields?.unmapped ?? 0
      return unmapped > 0 ? <ErrorState code="validation_failed" /> : null
    }
    return <ErrorState code={isApiError(error) ? error.code : undefined} error={error} key={fallbackCodes.join()} />
  }

  const onSave = () => {
    setShowErrors(true)
    if (validation.valid) {
      saveMutation.reset()
      setConfirmSave(true)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {notice !== null && (
        <p role="status" className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success">
          {t(notice === 'saved' ? 'roster_panel.saved' : 'roster_panel.swapped')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-link">
          {t('roster_panel.role', { role })}
        </span>
        <span
          role="status"
          className={`rounded-full border px-2.5 py-0.5 ${
            data.balanced ? 'border-success/40 bg-success/10 text-success' : 'border-warning/40 bg-warning/10 text-warning'
          }`}
        >
          {data.balanced ? t('roster_panel.balanced') : t('roster_panel.not_balanced')}
        </span>
      </div>

      <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
      {!editable ? (
        <div className="flex min-w-0 flex-col gap-3">
          <h3 className="font-display text-base font-semibold">{t('roster_panel.members_heading')}</h3>
          {data.members.length === 0 ? (
            <p className="text-sm text-fg-secondary">{t('errors.roster_empty')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-md border border-line bg-code text-sm">
              {data.members.map((member) => (
                <li key={member.id} data-member-id={member.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                  <span className="min-w-0 break-words text-fg">{member.name}</span>
                  <span className="text-fg-secondary">{t('roster_panel.count', { count: data.counts[member.id] ?? 0 })}</span>
                  {member.unavailable.length > 0 && (
                    <span className="w-full font-mono text-xs text-fg-muted">
                      {t('roster_panel.member_unavailable_dates')}: {member.unavailable.join(', ')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
      <div className="flex min-w-0 flex-col gap-3">
        <h3 className="font-display text-base font-semibold">{t('roster_panel.members_heading')}</h3>
        {members.length === 0 && <p className="text-sm text-fg-secondary">{t('errors.roster_empty')}</p>}
        {fieldError('members') && <p role="alert" className="text-sm text-danger">{fieldError('members')}</p>}
        <div className="overflow-hidden rounded-md border border-line bg-code">
          {members.length > 0 && (
            <div
              aria-hidden="true"
              className={`hidden border-b border-line px-3 py-2 text-xs font-medium text-fg-muted ${MEMBER_GRID}`}
            >
              <span>{t('roster_panel.member_id')}</span>
              <span>{t('roster_panel.member_name')}</span>
              <span>{t('roster_panel.member_unavailable_dates')}</span>
              <span className="text-right">#</span>
              <span />
            </div>
          )}
          <ul className="flex flex-col divide-y divide-line">
            {members.map((m, index) => (
              <li key={index} className={`flex flex-col gap-2 px-3 py-3 md:py-2 ${MEMBER_GRID}`}>
                <MemberField
                  label={t('roster_panel.member_id')}
                  value={m.id}
                  mono
                  error={fieldError(`members.${index}.id`)}
                  onChange={(v) => updateMember(index, { id: v })}
                />
                <MemberField
                  label={t('roster_panel.member_name')}
                  value={m.name}
                  error={fieldError(`members.${index}.name`)}
                  onChange={(v) => updateMember(index, { name: v })}
                />
                <MemberField
                  label={t('roster_panel.member_unavailable_dates')}
                  value={m.unavailable}
                  mono
                  placeholder="YYYY-MM-DD"
                  error={fieldError(`members.${index}.unavailable`)}
                  onChange={(v) => updateMember(index, { unavailable: v })}
                />
                <div className="flex items-center justify-between gap-2 md:contents">
                  <p
                    title={t('roster_panel.count', { count: data.counts[m.id] ?? 0 })}
                    className="text-sm text-fg-secondary md:flex md:min-h-11 md:items-center md:justify-end md:font-mono"
                  >
                    <span className="md:sr-only">{t('roster_panel.count', { count: data.counts[m.id] ?? 0 })}</span>
                    <span aria-hidden="true" className="hidden md:inline">
                      {data.counts[m.id] ?? 0}
                    </span>
                  </p>
                  <button
                    type="button"
                    aria-label={t('roster_panel.remove_member')}
                    title={t('roster_panel.remove_member')}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-fg-muted hover:bg-danger/10 hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    onClick={() => {
                      setNotice(null)
                      setDraft(members.filter((_, i) => i !== index))
                    }}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON_CLASS}
            onClick={() => {
              setNotice(null)
              setDraft([...members, { id: '', name: '', unavailable: '' }])
            }}
          >
            <span aria-hidden="true">+</span>
            {t('roster_panel.add_member')}
          </button>
          <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={onSave} disabled={saveMutation.isPending}>
            {t('roster_panel.save')}
          </button>
        </div>
        {confirmSave && (
          <ConfirmStep
            titleKey="roster_panel.save_confirm_title"
            onConfirm={() => saveMutation.mutate()}
            onCancel={() => setConfirmSave(false)}
            pending={saveMutation.isPending}
          >
            <p>{t('roster_panel.save_confirm_body', { count: members.length })}</p>
          </ConfirmStep>
        )}
        {renderMutationError(saveMutation.error, ['save'])}
      </div>
      )}

      <div className="flex min-w-0 flex-col gap-3">
        <h3 className="font-display text-base font-semibold">{t('roster_panel.assignments_heading')}</h3>
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-md border border-line bg-code text-sm">
          {data.assignments.map((a) => (
            <li key={a.date} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="font-mono text-xs text-fg-muted">{a.date}</span>
              <span className={`min-w-0 truncate text-right ${a.member_id === null ? 'text-warning' : 'text-fg'}`}>
                {nameOf(a.member_id) ?? t('roster_panel.none_available', { role })}
                {a.swapped && (
                  <span className="ml-1.5 rounded-full border border-info/40 bg-info/10 px-1.5 text-xs text-info">
                    {t('roster_duty.swapped')}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
        {editable && dates.length >= 2 && (
          <div className="flex flex-col gap-2 rounded-md border border-line bg-code p-3">
            <h3 className="font-display text-sm font-semibold">{t('roster_panel.swap_heading')}</h3>
            <div className="grid grid-cols-2 gap-2">
              <DateSelect label={t('roster_panel.swap_date_a')} value={swapA} dates={dates} onChange={(v) => { setNotice(null); setSwapA(v) }} />
              <DateSelect label={t('roster_panel.swap_date_b')} value={swapB} dates={dates} onChange={(v) => { setNotice(null); setSwapB(v) }} />
            </div>
            <div>
              <button
                type="button"
                className={BUTTON_CLASS}
                disabled={swapA === '' || swapB === '' || swapMutation.isPending}
                onClick={() => { swapMutation.reset(); setConfirmSwap(true) }}
              >
                {t('roster_panel.swap_button')}
              </button>
            </div>
            {confirmSwap && (
              <ConfirmStep
                titleKey="roster_panel.swap_confirm_title"
                onConfirm={() => swapMutation.mutate()}
                onCancel={() => setConfirmSwap(false)}
                pending={swapMutation.isPending}
              >
                <p>{t('roster_panel.swap_confirm_body', { a: swapA, b: swapB })}</p>
              </ConfirmStep>
            )}
            {renderMutationError(swapMutation.error, ['swap'])}
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

type MemberFieldProps = {
  label: string
  value: string
  error?: string
  mono?: boolean
  placeholder?: string
  onChange: (value: string) => void
}

/** One input of a member row. From `md:` the label is visually hidden; the column header names it. */
function MemberField({ label, value, error, mono = false, placeholder, onChange }: MemberFieldProps) {
  const id = useId()
  const errId = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-fg-muted md:sr-only">
        {label}
      </label>
      <input
        id={id}
        className={`${INPUT_CLASS} ${mono ? 'font-mono' : ''}`}
        placeholder={placeholder}
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={error !== undefined ? errId : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error !== undefined && (
        <p id={errId} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

function DateSelect({ label, value, dates, onChange }: { label: string; value: string; dates: string[]; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-fg-muted">
        {label}
      </label>
      <select id={id} className={`${INPUT_CLASS} font-mono`} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {dates.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </select>
    </div>
  )
}
