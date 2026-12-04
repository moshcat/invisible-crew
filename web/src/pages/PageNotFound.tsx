import BackToCrewList from '../components/BackToCrewList.tsx'
import { t, useLocale } from '../i18n/index.ts'

/** Content for an unknown path below a known crew, e.g. `/:crew/x`. */
export default function PageNotFound() {
  useLocale()

  return (
    <section className="flex flex-col gap-4">
      <p className="text-base">{t('errors.not_found')}</p>
      <BackToCrewList />
    </section>
  )
}
