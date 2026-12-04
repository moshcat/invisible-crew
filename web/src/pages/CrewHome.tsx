import { useId, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon.tsx'
import { t, useLocale } from '../i18n/index.ts'
import { useCrew } from '../lib/crew/crewContext.ts'

/**
 * The page at `/:crew`, the target of the Crew_Picker links. The Contract has
 * no endpoint that lists a crew's events, so it asks for the event link, or
 * the event code (the last part of that link) and opens `/:crew/e/:code`.
 */
export default function CrewHome() {
  useLocale()
  const { crew } = useCrew()
  const navigate = useNavigate()
  const inputId = useId()
  const hintId = useId()
  const [code, setCode] = useState('')
  const slug = code.trim().replace(/^\/+|\/+$/g, '')

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (slug === '') return
    navigate(`/${encodeURIComponent(crew)}/e/${encodeURIComponent(slug)}`)
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-base text-fg-secondary sm:text-lg">{t('crew_home.body')}</p>
      <form
        onSubmit={onSubmit}
        className="flex max-w-xl flex-col gap-3 rounded-lg border border-line bg-raised p-4 shadow-sm sm:p-5"
      >
        <label htmlFor={inputId} className="font-display text-base font-semibold">
          {t('crew_home.code_label')}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id={inputId}
            type="text"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            aria-describedby={hintId}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="min-h-11 w-full min-w-0 flex-1 rounded-sm border border-line bg-code px-3 font-mono text-base text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <button
            type="submit"
            disabled={slug === ''}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-accent px-5 text-sm font-medium text-on-accent hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-page disabled:cursor-not-allowed disabled:bg-sunken disabled:text-fg-muted"
          >
            {t('crew_home.open')}
            <Icon name="chevronRight" />
          </button>
        </div>
        <p id={hintId} className="text-xs text-fg-muted">
          {t('crew_home.code_hint', { path: `/${crew}/e/` })}
        </p>
      </form>
    </div>
  )
}
