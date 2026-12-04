import { Link } from 'react-router-dom'
import { t, useLocale } from '../i18n/index.ts'

/** Link to the Crew_Picker at `/`, with a thumb-sized tap target. */
export default function BackToCrewList() {
  useLocale()

  return (
    <Link
      to="/"
      className="inline-flex min-h-11 items-center self-start rounded-md border border-line bg-panel px-4 text-base font-medium text-info hover:bg-card focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {t('crew_not_found.back')}
    </Link>
  )
}
