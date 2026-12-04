import { useId } from 'react'
import { t, useLocale, type LocaleCrewInput, type MessageKey } from '../i18n/index.ts'
import { languageSwitcherOptions } from './languageSwitcherOptions.ts'

const OPTION_LABEL: Record<'id' | 'en', MessageKey> = {
  id: 'language.id',
  en: 'language.en',
}

type LanguageSwitcherProps = {
  /**
   * The loaded Crew_Config, or `null`/omitted while it loads. Only its
   * `locales` are offered; before it loads, `id` and `en` are offered.
   */
  crew?: LocaleCrewInput | null
  className?: string
}

/**
 * Lets the user change the active locale (Requirements 2.6, 2.7, 2.8).
 * The choice is saved in `localStorage` and applied without a page reload.
 */
export function LanguageSwitcher({ crew = null, className }: LanguageSwitcherProps) {
  const { locale, setLocale } = useLocale(crew)
  const selectId = useId()
  const options = languageSwitcherOptions(crew?.locales)

  return (
    <div className={['flex items-center gap-2', className].filter(Boolean).join(' ')}>
      <label htmlFor={selectId} className="text-sm font-medium">
        {t('language.label')}
      </label>
      <select
        id={selectId}
        value={locale}
        onChange={(event) => setLocale(event.target.value)}
        className="min-h-11 min-w-11 rounded-md border border-gray-300 bg-white px-3 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        {options.map((option) => (
          <option key={option} value={option} lang={option}>
            {t(OPTION_LABEL[option])}
          </option>
        ))}
      </select>
    </div>
  )
}
