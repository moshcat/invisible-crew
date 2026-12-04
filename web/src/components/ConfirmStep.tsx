import { useEffect, useId, useRef, type ReactNode } from 'react'
import { t, useLocale, type MessageKey } from '../i18n/index.ts'

type ConfirmStepProps = {
  /** Catalog key of the heading, e.g. "Apply this delay?". */
  titleKey: MessageKey
  /** The summary of what will happen. */
  children: ReactNode
  /** Called only on an explicit yes; the caller sends the final request here (Requirement 21.6). */
  onConfirm: () => void
  onCancel: () => void
  /** Catalog key of the yes button. Defaults to `common.confirm`. */
  confirmLabelKey?: MessageKey
  /** Disables both buttons while the final request is in flight, so it is not sent twice. */
  pending?: boolean
}

// Cancel and yes share one class list, so they always have the same size and
// prominence (Requirement 21.7). Tap targets are at least 44 px (Requirement 21.10).
const BUTTON_CLASS =
  'min-h-11 min-w-11 w-full rounded-md border-2 border-gray-800 bg-white px-4 text-base font-semibold text-gray-900 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

/**
 * Confirm_Step shown before any action that schedules or broadcasts
 * (Requirement 21.6). Focus moves to the heading when it opens, so keyboard
 * and screen reader users land on the summary (Requirement 21.11).
 */
export default function ConfirmStep({
  titleKey,
  children,
  onConfirm,
  onCancel,
  confirmLabelKey = 'common.confirm',
  pending = false,
}: ConfirmStepProps) {
  useLocale()
  const headingId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-md border border-gray-300 bg-white p-4"
    >
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        {t(titleKey)}
      </h2>
      <div className="text-base">{children}</div>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onCancel} disabled={pending} className={BUTTON_CLASS}>
          {t('common.cancel')}
        </button>
        <button type="button" onClick={onConfirm} disabled={pending} className={BUTTON_CLASS}>
          {t(confirmLabelKey)}
        </button>
      </div>
    </section>
  )
}
