import BackToCrewList from '../components/BackToCrewList.tsx'
import PageLayout from '../components/PageLayout.tsx'
import { t, useLocale } from '../i18n/index.ts'

/** Shown when `:crew` is not a key of the Crew_Registry (Requirement 1.5). No request is sent. */
export default function CrewNotFoundPage() {
  useLocale()

  return (
    <PageLayout heading={t('crew_not_found.title')}>
      <p className="text-base">{t('crew_not_found.body')}</p>
      <BackToCrewList />
    </PageLayout>
  )
}
