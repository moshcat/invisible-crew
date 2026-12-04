import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useState, type FormEvent } from 'react'
import ConfirmStep from '../../components/ConfirmStep.tsx'
import ErrorState from '../../components/ErrorState.tsx'
import { formatDate, formatTime, t, useLocale, type Locale, type MessageKey } from '../../i18n/index.ts'
import { isApiError } from '../../lib/api/apiClient.ts'
import { getToday, postDelayApply, postDelayPreview } from '../../lib/api/contractApi.ts'
import type {
  DelayApplyResponse,
  DelayPlan,
  DelayPlanName,
  DelayPreview,
  RemainingSession,
  TodayResponse,
} from '../../lib/api/contractTypes.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'
import { organizerMeta } from '../../lib/auth/organizerAuth.ts'
import { todayQueryKey } from '../../lib/hooks/useToday.ts'

/** Allowed delay in whole minutes (Requirement 10.3, docs/api.md). */
export const DELAY_MIN_MINUTES = 1
export const DELAY_MAX_MINUTES = 240

const PLANS: readonly DelayPlanName[] = ['shift', 'compress']

const PLAN_LABEL: Record<DelayPlanName, MessageKey> = {
  shift: 'delay.plan_shift',
  compress: 'delay.plan_compress',
}

const PLAN_DESCRIPTION: Record<DelayPlanName, MessageKey> = {
  shift: 'delay.plan_shift_desc',
  compress: 'delay.plan_compress_desc',
}

/** Preview errors that only get their translated message (Requirement 10.13). */
const PREVIEW_TERMINAL_CODES: readonly string[] = ['no_event_today', 'event_ended', 'program_not_confirmed']

/** Apply errors that offer a new preview (Requirement 10.12). */
const APPLY_STALE_CODES: readonly string[] = ['no_pending_delay', 'delay_preview_stale']

const BUTTON_CLASS =
  'min-h-11 min-w-11 rounded-md border border-line-strong bg-transparent px-4 text-base font-medium text-fg hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:opacity-60'

const PRIMARY_BUTTON_CLASS =
  'min-h-11 min-w-11 rounded-md border border-accent bg-accent px-5 text-base font-medium text-on-accent hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:opacity-60'

/** Parses the minutes field. Returns the integer when it is 1 to 240, else `null`. */
export function parseDelayMinutes(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d{1,3}$/.test(trimmed)) return null
  const minutes = Number(trimmed)
  return minutes >= DELAY_MIN_MINUTES && minutes <= DELAY_MAX_MINUTES ? minutes : null
}

/**
 * Formats an ISO datetime as a time of day at the UTC offset written in the
 * string, which is the event's offset. The preview response carries no
 * timezone name, so this avoids an extra request and never shifts to the
 * browser's timezone.
 */
function formatEventTime(iso: string, locale: Locale): string {
  const match = /(?:([+-])(\d{2}):(\d{2})|Z)$/.exec(iso)
  const ms = Date.parse(iso)
  if (match === null || Number.isNaN(ms)) return iso
  const sign = match[1] === '-' ? -1 : 1
  const offsetMs = match[1] === undefined ? 0 : sign * (Number(match[2]) * 60 + Number(match[3])) * 60_000
  return formatTime(new Date(ms + offsetMs).toISOString(), 'UTC', locale)
}

/**
 * Server clock minus browser clock, in ms: the server's `now` minus the
 * browser time the response was stored (`dataUpdatedAt`). 0 when unknown.
 */
export function clockOffsetMs(serverNow: string | undefined, receivedAtMs: number): number {
  if (serverNow === undefined || receivedAtMs <= 0) return 0
  const serverMs = Date.parse(serverNow)
  return Number.isNaN(serverMs) ? 0 : serverMs - receivedAtMs
}

/** `mm:ss` of the whole seconds left. */
function formatCountdown(seconds: number): string {
  const mm = Math.floor(seconds / 60)
  const ss = seconds % 60
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}

function nextDateOf(error: unknown): string | null {
  if (!isApiError(error) || error.code !== 'no_event_today') return null
  const details = error.details
  if (typeof details !== 'object' || details === null) return null
  const value = (details as Record<string, unknown>).next_date
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * Delay_Panel (Requirement 10). The Organizer enters minutes, compares the
 * `shift` and `compress` plans, and applies one only after an explicit yes in
 * the Confirm_Step. The preview counts down to `expires_at` every second.
 */
export default function DelayPanel({ slug }: { slug: string }) {
  const { locale } = useLocale()
  const ctx = useApiContext()
  const queryClient = useQueryClient()
  const headingId = useId()
  const inputId = useId()
  const hintId = useId()

  const [minutesInput, setMinutesInput] = useState('')
  const [preview, setPreview] = useState<DelayPreview | null>(null)
  const [confirmPlan, setConfirmPlan] = useState<DelayPlanName | null>(null)
  const [applied, setApplied] = useState<DelayApplyResponse | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const previewMutation = useMutation({
    mutationFn: (minutes: number) => postDelayPreview(ctx, slug, { minutes }),
    meta: organizerMeta(ctx.crew),
    onSuccess: (data) => {
      setNow(Date.now())
      setPreview(data)
    },
  })

  const applyMutation = useMutation({
    mutationFn: (plan: DelayPlanName) => postDelayApply(ctx, slug, { plan }),
    meta: organizerMeta(ctx.crew),
    onSuccess: (data) => {
      setApplied(data)
      setPreview(null)
      setConfirmPlan(null)
      void queryClient.invalidateQueries({ queryKey: todayQueryKey(ctx.crew, slug) })
      void queryClient.invalidateQueries({ queryKey: [ctx.crew, 'events', slug, 'announcements'] })
    },
    onError: () => {
      setConfirmPlan(null)
    },
  })

  // Count down on the server's clock: `now` from GET /today minus the browser
  // time it arrived gives the offset. Reads the dashboard's cached `today`
  // query and never fetches it; without cached data the offset is 0.
  // `enabled: false` with the real queryFn (not `skipToken`): the query is
  // shared with the dashboard's Today column, and a `skipToken` observer would
  // leave the shared query without a queryFn, so its refetch after apply failed.
  const todayCache = useQuery<TodayResponse>({
    queryKey: todayQueryKey(ctx.crew, slug),
    queryFn: ({ signal }) => getToday({ ...ctx, signal }, slug),
    enabled: false,
  })
  const serverOffsetMs = clockOffsetMs(todayCache.data?.now, todayCache.dataUpdatedAt)

  const expiresAtMs = preview === null ? Number.NaN : Date.parse(preview.expires_at)
  const secondsLeft = Number.isNaN(expiresAtMs)
    ? 0
    : Math.max(0, Math.ceil((expiresAtMs - (now + serverOffsetMs)) / 1000))
  const expired = preview !== null && secondsLeft === 0

  // Per-second countdown while a preview is live (Requirement 10.6).
  useEffect(() => {
    if (preview === null || expired) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [preview, expired])

  const minutes = parseDelayMinutes(minutesInput)

  function requestPreview(value: number) {
    setApplied(null)
    setConfirmPlan(null)
    setPreview(null)
    applyMutation.reset()
    previewMutation.mutate(value)
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (minutes === null || previewMutation.isPending) return
    requestPreview(minutes)
  }

  function requestNewPreview() {
    const value = preview?.minutes ?? previewMutation.variables ?? minutes
    if (value === null || value === undefined) return
    requestPreview(value)
  }

  const previewError = previewMutation.isError ? previewMutation.error : null
  const previewErrorCode = isApiError(previewError) ? previewError.code : null
  const nextDate = nextDateOf(previewError)

  const applyError = applyMutation.isError ? applyMutation.error : null
  const applyErrorCode = isApiError(applyError) ? applyError.code : null
  const applyStale = applyErrorCode !== null && APPLY_STALE_CODES.includes(applyErrorCode)

  const showConfirm = preview !== null && confirmPlan !== null && (!expired || applyMutation.isPending)

  return (
    <section aria-labelledby={headingId} data-panel="delay" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="flex items-center gap-2 font-display text-lg font-semibold">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 text-warning" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
          </svg>
          {t('delay.heading')}
        </h3>
        <p className="text-base text-fg-secondary">{t('delay.intro')}</p>
      </div>

      <form
        onSubmit={onSubmit}
        noValidate
        className="flex flex-col gap-2 rounded-md border border-line bg-card p-4 sm:flex-row sm:items-end sm:gap-3"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-base font-medium">
            {t('delay.minutes_label')}
          </label>
          <input
            id={inputId}
            type="number"
            inputMode="numeric"
            min={DELAY_MIN_MINUTES}
            max={DELAY_MAX_MINUTES}
            step={1}
            value={minutesInput}
            onChange={(event) => setMinutesInput(event.target.value)}
            aria-describedby={hintId}
            aria-invalid={minutesInput !== '' && minutes === null}
            className="min-h-11 w-40 rounded-md border border-line-strong bg-panel px-3 font-mono text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <p id={hintId} className="text-sm text-fg-muted">
            {t('delay.minutes_hint', { min: DELAY_MIN_MINUTES, max: DELAY_MAX_MINUTES })}
          </p>
        </div>
        <button
          type="submit"
          disabled={minutes === null || previewMutation.isPending}
          className={`${PRIMARY_BUTTON_CLASS} sm:mb-7`}
        >
          {previewMutation.isPending ? t('common.loading') : t('delay.submit')}
        </button>
      </form>

      {previewError !== null && (
        <div className="flex flex-col gap-2">
          {previewErrorCode !== null && PREVIEW_TERMINAL_CODES.includes(previewErrorCode) ? (
            <ErrorState code={previewErrorCode} />
          ) : (
            <ErrorState error={previewError} onRetry={requestNewPreview} />
          )}
          {nextDate !== null && (
            <p className="text-base text-fg-secondary">{t('timeline.next_date', { date: formatDate(nextDate) })}</p>
          )}
        </div>
      )}

      {applied !== null && <AppliedNotice applied={applied} />}

      {applyError !== null && (
        <div className="flex flex-col gap-2">
          {applyStale && applyErrorCode !== null ? (
            <>
              <ErrorState code={applyErrorCode} />
              <button
                type="button"
                onClick={requestNewPreview}
                disabled={previewMutation.isPending}
                className={`${BUTTON_CLASS} self-start`}
              >
                {t('delay.new_preview')}
              </button>
            </>
          ) : (
            <ErrorState
              error={applyError}
              onRetry={() => {
                // A retry goes back through the Confirm_Step (Requirement 10.11).
                const plan = applyMutation.variables
                applyMutation.reset()
                if (plan !== undefined && preview !== null && !expired) setConfirmPlan(plan)
              }}
            />
          )}
        </div>
      )}

      {preview !== null && (
        <div
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4 shadow-sm"
          data-preview-minutes={preview.minutes}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h4 className="flex items-center gap-2 font-display text-base font-semibold">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-warning" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 4 2.5 20h19L12 4ZM12 10v4M12 17h.01" />
              </svg>
              {t('delay.preview_heading', { minutes: preview.minutes })}
            </h4>
            {expired ? (
              <div role="status" className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/10 p-3">
                <p className="text-base">{t('delay.expired')}</p>
                <button
                  type="button"
                  onClick={requestNewPreview}
                  disabled={previewMutation.isPending}
                  className={`${BUTTON_CLASS} self-start`}
                >
                  {t('delay.new_preview')}
                </button>
              </div>
            ) : (
              <p className="self-start rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-sm text-fg-secondary">
                {t('delay.expires_in')}{' '}
                <time role="timer" dateTime={`PT${secondsLeft}S`} className="font-mono font-semibold text-warning">
                  {formatCountdown(secondsLeft)}
                </time>
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {PLANS.map((name) => (
              <PlanCard
                key={name}
                name={name}
                plan={preview[name]}
                remaining={preview.remaining}
                locale={locale}
                canApply={!expired && confirmPlan === null && !applyMutation.isPending}
                onApply={() => {
                  applyMutation.reset()
                  setConfirmPlan(name)
                }}
              />
            ))}
          </div>
        </div>
      )}

      {showConfirm && preview !== null && confirmPlan !== null && (
        <ConfirmStep
          titleKey="delay.confirm_title"
          confirmLabelKey="delay.confirm_yes"
          pending={applyMutation.isPending}
          onCancel={() => setConfirmPlan(null)}
          onConfirm={() => {
            if (applyMutation.isPending) return
            applyMutation.mutate(confirmPlan)
          }}
        >
          <div className="flex flex-col gap-2">
            <p className="font-medium">{t('delay.confirm_plan', { plan: t(PLAN_LABEL[confirmPlan]) })}</p>
            <PlanTimes plan={preview[confirmPlan]} remaining={preview.remaining} locale={locale} />
            <PlanTotals plan={preview[confirmPlan]} locale={locale} />
            <p>{t('delay.confirm_statement')}</p>
          </div>
        </ConfirmStep>
      )}
    </section>
  )
}

type PlanCardProps = {
  name: DelayPlanName
  plan: DelayPlan
  remaining: RemainingSession[]
  locale: Locale
  canApply: boolean
  onApply: () => void
}

function PlanCard({ name, plan, remaining, locale, canApply, onApply }: PlanCardProps) {
  return (
    <article
      data-plan={name}
      className="flex flex-col gap-3 rounded-md border border-line bg-code p-4 transition-colors hover:border-accent/60"
    >
      <div className="flex flex-col gap-1">
        <h5 className="font-display text-base font-semibold text-link">{t(PLAN_LABEL[name])}</h5>
        <p className="text-sm text-fg-secondary">{t(PLAN_DESCRIPTION[name])}</p>
      </div>
      <PlanTimes plan={plan} remaining={remaining} locale={locale} />
      <PlanTotals plan={plan} locale={locale} />
      {canApply && (
        <button type="button" onClick={onApply} className={`${PRIMARY_BUTTON_CLASS} self-start`}>
          {t('delay.apply', { plan: t(PLAN_LABEL[name]) })}
        </button>
      )}
    </article>
  )
}

function PlanTimes({ plan, remaining, locale }: { plan: DelayPlan; remaining: RemainingSession[]; locale: Locale }) {
  const byId = new Map(remaining.map((session) => [session.id, session]))
  return (
    <ol className="flex flex-col divide-y divide-line overflow-hidden rounded-sm border border-line">
      {plan.sessions.map((session) => {
        const before = byId.get(session.id)
        return (
          <li key={session.id} data-session-id={session.id} className="flex flex-col gap-0.5 px-3 py-2 text-base">
            <span className="font-medium">{before?.title || session.id}</span>
            <span className="font-mono text-sm text-link">
              <time dateTime={session.start}>{formatEventTime(session.start, locale)}</time>
              {'–'}
              <time dateTime={session.end}>{formatEventTime(session.end, locale)}</time>
            </span>
            {before !== undefined && (
              <span className="font-mono text-xs text-fg-muted line-through decoration-fg-muted/60">
                {t('delay.session_was', {
                  start: formatEventTime(before.start, locale),
                  end: formatEventTime(before.end, locale),
                })}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function PlanTotals({ plan, locale }: { plan: DelayPlan; locale: Locale }) {
  return (
    <dl className="flex flex-col gap-1 text-sm text-fg-secondary">
      <div className="flex gap-2">
        <dt className="font-medium">{t('delay.ends_at')}</dt>
        <dd>
          <time dateTime={plan.ends_at}>{formatEventTime(plan.ends_at, locale)}</time>
        </dd>
      </div>
      <div className="flex gap-2">
        <dt className="font-medium">{t('delay.overrun')}</dt>
        <dd data-overrun-minutes={plan.overrun_minutes}>
          {t('delay.minutes_value', { minutes: plan.overrun_minutes })}
        </dd>
      </div>
    </dl>
  )
}

function AppliedNotice({ applied }: { applied: DelayApplyResponse }) {
  return (
    <div role="status" className="flex flex-col gap-2 rounded-md border border-success/40 bg-success/10 p-4 text-base">
      <p className="font-semibold">{t('delay.applied_heading')}</p>
      {/* Notice text from the API, rendered as plain text (Requirement 10.10). */}
      <p className="whitespace-pre-line">{applied.notice.text}</p>
      <p className="text-sm">{t('delay.reminders_rescheduled', { count: applied.reminders_rescheduled })}</p>
    </div>
  )
}
