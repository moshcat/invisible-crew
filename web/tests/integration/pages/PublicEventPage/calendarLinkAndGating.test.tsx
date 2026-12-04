import { act, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { applyLocale } from '../../../../src/i18n/index.ts'
import type { CrewPlugin } from '../../../../src/lib/api/contractTypes.ts'
import { renderPlugins } from '../../../../src/plugins/registry.tsx'
import { BASE_URL, renderPanel, SLUG } from '../../../support/groupCPanelHarness.tsx'
import CalendarLink from '../../../../src/pages/PublicEventPage/CalendarLink.tsx'

// Requirements 20.2, 20.4, 20.6

describe('CalendarLink', () => {
  it('follows the active locale in ?lang=', () => {
    renderPanel(<CalendarLink slug={SLUG} />)
    const link = () => document.querySelector<HTMLAnchorElement>('section[data-section="calendar"] a')!
    expect(link().getAttribute('href')).toBe(`${BASE_URL}/events/${SLUG}/calendar.ics?lang=en`)
    act(() => applyLocale('id'))
    expect(link().getAttribute('href')).toBe(`${BASE_URL}/events/${SLUG}/calendar.ics?lang=id`)
    act(() => applyLocale('en'))
    expect(link().getAttribute('href')).toContain('lang=en')
    expect(screen.getByRole('button')).toBeTruthy()
  })
})

describe('renderPlugins homework gating', () => {
  it('skips a listed homework plugin as an unknown id', () => {
    const plugins: CrewPlugin[] = [{ id: 'homework', config: {} }]
    expect(renderPlugins(plugins, { slug: SLUG })).toHaveLength(0)
  })

  it('still renders known plugins around the skipped homework id', () => {
    const plugins: CrewPlugin[] = [
      { id: 'homework', config: {} },
      { id: 'phases', config: { phases: [], timezone: 'Asia/Jakarta' } },
    ]
    const out = renderPlugins(plugins, { slug: SLUG }) as Array<{ key: string }>
    expect(out).toHaveLength(1)
    expect(out[0].key).toBe('1-phases')
  })
})
