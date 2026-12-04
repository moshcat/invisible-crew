import { t, useLocale, type MessageKey } from '../i18n/index.ts'

type LoadingStateProps = {
  /** Catalog key of the visible text. Defaults to `common.loading`. */
  labelKey?: MessageKey
  className?: string
}

/**
 * Loading placeholder for a request-backed section (Requirement 21.9).
 * It is a polite live region, so screen readers announce it once.
 */
export default function LoadingState({ labelKey = 'common.loading', className }: LoadingStateProps) {
  useLocale()

  return (
    <div
      role="status"
      aria-live="polite"
      className={['flex min-h-11 items-center gap-3 py-2 text-base text-fg-secondary', className]
        .filter(Boolean)
        .join(' ')}
    >
      <span
        aria-hidden="true"
        className="size-5 shrink-0 animate-spin rounded-full border-2 border-line border-t-blue-600 motion-reduce:animate-none"
      />
      <span>{t(labelKey)}</span>
    </div>
  )
}
