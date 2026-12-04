import { t, translateApiError, translateError, useLocale, type MessageVars } from '../i18n/index.ts'

type ErrorStateProps = {
  /**
   * An `error.code`, a refusal code or `network_error`. Unknown codes show the
   * generic message, never the raw code (Requirement 21.3).
   */
  code?: string
  /** Any thrown value, used when `code` is not given. Non-`ApiError` values show the generic message. */
  error?: unknown
  /** Values for `{name}` placeholders, inserted as plain text (Requirement 21.5). */
  vars?: MessageVars
  /** Shows a retry button when given (Requirement 21.9). */
  onRetry?: () => void
  className?: string
}

/**
 * Error state of a request-backed section. The text comes from the message
 * catalogs only; `error.details` is never shown as prose (Requirement 21.4).
 */
export default function ErrorState({ code, error, vars, onRetry, className }: ErrorStateProps) {
  useLocale()
  const message = code !== undefined ? translateError(code, vars) : translateApiError(error)

  return (
    <div
      role="alert"
      className={[
        'flex flex-col gap-3 rounded-md border border-danger/30 bg-danger/10 p-4 text-base text-danger',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <p>{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 min-w-11 self-start rounded-md border border-danger bg-panel px-4 text-base font-medium text-danger hover:bg-danger/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
        >
          {t('common.retry')}
        </button>
      )}
    </div>
  )
}
