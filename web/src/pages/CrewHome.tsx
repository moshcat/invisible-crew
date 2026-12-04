import { t, useLocale } from '../i18n/index.ts'

/**
 * The page at `/:crew`, the target of the Crew_Picker links. The Contract has
 * no endpoint that lists a crew's events, so it asks for the event link.
 */
export default function CrewHome() {
  useLocale()

  return <p className="text-base">{t('crew_home.body')}</p>
}
