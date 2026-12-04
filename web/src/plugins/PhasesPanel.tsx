import { useId } from 'react'
import { formatDate, t, useLocale } from '../i18n/index.ts'
import type { ProgramPhase } from '../lib/api/contractTypes.ts'

type PhaseLike = Pick<ProgramPhase, 'id' | 'title' | 'start_date' | 'end_date'>

/** Returns today's calendar date (YYYY-MM-DD) in `timeZone`; falls back to UTC for an invalid zone. */
function todayIn(now: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now)
  } catch {
    return now.toISOString().slice(0, 10)
  }
}

/**
 * Orders phases by `start_date` (stable, input not mutated) and marks exactly the
 * first phase whose [start_date, end_date] range contains today in `timeZone`.
 */
export function orderPhasesWithCurrent<T extends PhaseLike>(
  phases: readonly T[],
  now: Date,
  timeZone?: string,
): { phase: T; current: boolean }[] {
  const ordered = [...phases].sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0))
  const today = todayIn(now, timeZone)
  let found = false
  return ordered.map((phase) => {
    const current = !found && phase.start_date <= today && today <= phase.end_date
    if (current) found = true
    return { phase, current }
  })
}

function readPhases(value: unknown): PhaseLike[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (p): p is PhaseLike =>
      typeof p === 'object' &&
      p !== null &&
      typeof (p as PhaseLike).title === 'string' &&
      typeof (p as PhaseLike).start_date === 'string' &&
      typeof (p as PhaseLike).end_date === 'string',
  )
}

/**
 * Phases_Panel (Requirements 14.12, 14.13). The Contract has no GET program endpoint,
 * so the confirmed phases come in through `config.phases` (and `config.timezone`).
 */
export default function PhasesPanel({ config }: { config: Record<string, unknown> }) {
  useLocale()
  const ids = useId()
  const phases = readPhases(config.phases)
  const timezone = typeof config.timezone === 'string' ? config.timezone : undefined
  const rows = orderPhasesWithCurrent(phases, new Date(), timezone)

  return (
    <section aria-labelledby={`${ids}-heading`} data-panel="phases" className="flex flex-col gap-3">
      <h3 id={`${ids}-heading`} className="text-lg font-semibold">
        {t('phases_panel.heading')}
      </h3>
      {rows.length === 0 ? (
        <p className="text-base">{t('phases_panel.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {rows.map(({ phase, current }, index) => (
            <li
              key={`${index}-${phase.id ?? phase.title}`}
              data-current={current ? 'true' : undefined}
              aria-current={current ? 'step' : undefined}
              className={`rounded-md border p-3 ${current ? 'border-blue-700 bg-blue-50' : 'border-gray-300'}`}
            >
              <p className="font-semibold">{phase.title}</p>
              <p className="text-sm">
                {t('phases_panel.dates', {
                  start: formatDate(phase.start_date, timezone),
                  end: formatDate(phase.end_date, timezone),
                })}
              </p>
              {current && <p className="text-sm font-medium text-blue-900">{t('phases_panel.current')}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
