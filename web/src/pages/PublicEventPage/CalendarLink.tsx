import { useState } from 'react'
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
    <section data-section="calendar" className="flex min-w-0 flex-col gap-2">
      <h2 className="text-lg font-semibold">{t('calendar.title')}</h2>
      <div className="flex flex-wrap items-center gap-3">
        <a href={url} className="min-w-0 break-all underline">
          {t('calendar.subscribe')}
        </a>
        <button type="button" onClick={() => void copy()} className="rounded border px-3 py-1">
          {t('calendar.copy')}
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-sm">
        {status === 'copied' ? t('calendar.copied') : status === 'failed' ? t('calendar.copyFailed') : ''}
      </p>
    </section>
  )
}
