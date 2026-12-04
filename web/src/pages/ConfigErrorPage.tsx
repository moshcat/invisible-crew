import PageLayout from '../components/PageLayout.tsx'
import { t, useLocale } from '../i18n/index.ts'

/** Shown instead of the app when `VITE_CREWS` cannot be used (Requirement 1.2). */
export default function ConfigErrorPage() {
  useLocale()

  return (
    <PageLayout heading={t('config_error.title')}>
      <p role="alert" className="text-base">
        {t('config_error.body')}
      </p>
    </PageLayout>
  )
}
