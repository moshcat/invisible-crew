import { Link } from 'react-router-dom'
import Icon from '../components/Icon.tsx'
import PageLayout from '../components/PageLayout.tsx'
import { t, useLocale } from '../i18n/index.ts'
import { useCrewRegistry } from '../lib/crew/crewContext.ts'
import { listCrewNames } from '../lib/crew/crewRegistry.ts'

/** Host of a crew's API base URL, e.g. `localhost:8000`, or the raw value when it cannot be parsed. */
function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host
  } catch {
    return baseUrl
  }
}

/**
 * The page at `/`: one link per crew of the Crew_Registry (Requirement 1.3).
 * Each crew is a large card that is clickable as a whole (the link stretches
 * over the card). It uses only `VITE_CREWS`, so it sends no request.
 */
export default function CrewPicker() {
  useLocale()
  const registry = useCrewRegistry()
  const names = listCrewNames(registry)

  return (
    <PageLayout heading={t('crew_picker.title')}>
      <p className="max-w-prose text-base text-fg-secondary sm:text-lg">{t('crew_picker.description')}</p>
      {names.length === 0 ? (
        <p className="rounded-md border border-dashed border-line-strong bg-code p-5 text-base text-fg-secondary">
          {t('crew_picker.empty')}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {names.map((name) => (
            <li
              key={name}
              className="group relative flex min-h-20 items-center gap-4 rounded-lg border border-line bg-raised p-4 shadow-sm transition-colors hover:border-accent/60 hover:bg-card focus-within:ring-2 focus-within:ring-focus"
            >
              <span
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent/15 font-display text-lg font-semibold text-link"
              >
                {Array.from(name)[0]?.toLocaleUpperCase() ?? ''}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {/* The link text stays the crew name; `after:` stretches its click area over the card. */}
                <Link
                  to={`/${encodeURIComponent(name)}`}
                  className="font-display text-base font-semibold break-all text-fg no-underline after:absolute after:inset-0 after:rounded-lg hover:text-fg focus:outline-none"
                >
                  {name}
                </Link>
                <p className="font-mono text-xs break-all text-fg-muted">
                  {t('crew_picker.server', { host: hostOf(registry[name] ?? '') })}
                </p>
              </div>
              <Icon
                name="chevronRight"
                className="size-5 text-fg-muted transition-transform group-hover:translate-x-0.5 group-hover:text-link"
              />
            </li>
          ))}
        </ul>
      )}
    </PageLayout>
  )
}
