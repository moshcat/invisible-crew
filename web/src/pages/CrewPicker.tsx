import { Link } from 'react-router-dom'
import PageLayout from '../components/PageLayout.tsx'
import { t, useLocale } from '../i18n/index.ts'
import { useCrewRegistry } from '../lib/crew/crewContext.ts'
import { listCrewNames } from '../lib/crew/crewRegistry.ts'

/** The page at `/`: one link per crew of the Crew_Registry (Requirement 1.3). */
export default function CrewPicker() {
  useLocale()
  const names = listCrewNames(useCrewRegistry())

  return (
    <PageLayout heading={t('crew_picker.title')}>
      <p className="text-base text-gray-700">{t('crew_picker.description')}</p>
      {names.length === 0 ? (
        <p className="text-base">{t('crew_picker.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {names.map((name) => (
            <li key={name}>
              <Link
                to={`/${encodeURIComponent(name)}`}
                className="flex min-h-11 items-center rounded-md border border-gray-300 bg-white px-4 text-base font-medium break-all text-blue-800 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageLayout>
  )
}
