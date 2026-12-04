import type { ReactNode } from 'react'
import type { LocaleCrewInput } from '../i18n/index.ts'
import { LanguageSwitcher } from './LanguageSwitcher.tsx'

type PageLayoutProps = {
  /** Page heading. A data value such as `displayName` is shown as it is. */
  heading?: ReactNode
  /** The loaded Crew_Config, or `null` while none is loaded (Requirements 2.7, 2.8). */
  crew?: LocaleCrewInput | null
  children?: ReactNode
}

/**
 * Single-column page frame with the heading and the Language_Switcher, so the
 * switcher is visible on every page (Requirement 2.7).
 */
export default function PageLayout({ heading, crew = null, children }: PageLayoutProps) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-3 px-3 py-3 sm:gap-6 sm:px-6 sm:py-6 lg:has-[[data-page=organizer-dashboard]]:max-w-none lg:has-[[data-page=organizer-dashboard]]:px-6 lg:has-[[data-page=public-event]]:max-w-6xl">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3 sm:gap-3 sm:pb-4">
        {heading !== undefined ? (
          <h1 className="min-w-0 text-lg font-semibold break-words sm:text-2xl">{heading}</h1>
        ) : (
          <span aria-hidden="true" />
        )}
        <LanguageSwitcher crew={crew} />
      </header>
      <main className="flex flex-col gap-3 sm:gap-6">{children}</main>
    </div>
  )
}
