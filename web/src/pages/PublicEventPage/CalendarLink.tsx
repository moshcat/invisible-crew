import { useState } from 'react'
import Icon from '../../components/Icon.tsx'
import { t, useLocale } from '../../i18n/index.ts'
import { calendarUrl } from '../../lib/api/contractApi.ts'
import { useApiContext } from '../../lib/crew/crewContext.ts'

type CalendarLinkProps = {
  slug: string
}

function legacyCopy(text: string): boolean {
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(el)
    return ok
  } catch {
    return false
  }
}

/** Calendar subscribe link with copy button (Requirement 20.1-20.3). */
export default function CalendarLink({ slug }: CalendarLinkProps) {
  const { locale } = useLocale()
  const ctx = useApiContext()
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const url = calendarUrl(ctx, slug, locale)

  async function copy() {
    let ok = false
    try {
      await navigator.clipboard.writeText(url)
      ok = true
    } catch {
      ok = legacyCopy(url)
    }
    setStatus(ok ? 'copied' : 'failed')
  }

  return (
    <section data-section="calendar" className="flex min-w-0 flex-col gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="calendar" className="size-5 text-link" />
        {t('calendar.title')}
      </h2>
      <div className="flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-line bg-code py-1 pr-1 pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg-secondary">{url}</code>
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-sm border border-line px-3 text-sm text-fg hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Icon name="copy" className="size-3.5" />
          {t('calendar.copy')}
        </button>
      </div>
      <a
        href={url}
        className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-md border border-line-strong px-4 font-display text-sm font-medium text-fg no-underline hover:border-accent hover:bg-sunken hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        {t('calendar.subscribe')}
        <Icon name="external" className="size-3.5" />
      </a>
      <p role="status" aria-live="polite" className="text-sm text-success">
        {status === 'copied' ? t('calendar.copied') : status === 'failed' ? t('calendar.copyFailed') : ''}
      </p>
    </section>
  )
}
