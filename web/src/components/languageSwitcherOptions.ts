import { isLocale, SUPPORTED_LOCALES, type Locale } from '../i18n/index.ts'

/**
 * Locales the Language_Switcher offers (Requirements 2.7, 2.8).
 *
 * - No Crew_Config loaded yet (`null`, `undefined` or not an array): `id` and `en`.
 * - Otherwise: the crew's `locales` that are `id` or `en`, in the given order,
 *   without duplicates.
 * - A crew list with no supported locale also falls back to `id` and `en`, so
 *   the switcher is never empty.
 *
 * Pure and total: it never throws.
 */
export function languageSwitcherOptions(locales: readonly unknown[] | null | undefined): Locale[] {
  if (!Array.isArray(locales)) return [...SUPPORTED_LOCALES]
  const options: Locale[] = []
  for (const locale of locales) {
    if (isLocale(locale) && !options.includes(locale)) options.push(locale)
  }
  return options.length > 0 ? options : [...SUPPORTED_LOCALES]
}
