// Task 14.3 (Requirements 9.7, 9.8): `organizer_token_required` / `organizer_token_invalid`
// from any panel clears the saved token and shows the "organizer link is invalid" screen.
import { act, render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import AppShell from '../../../../src/AppShell.tsx'
import { applyLocale } from '../../../../src/i18n/index.ts'
import type { CrewConfig } from '../../../../src/lib/api/contractTypes.ts'
import { createQueryClient } from '../../../../src/lib/api/queryClient.ts'
import { server } from '../../../support/server.ts'

const BASE = 'https://alpha.test'
const CREWS = JSON.stringify({ alpha: BASE })

const PANELS: { name: string; config: CrewConfig }[] = [
  {
    name: 'Question_Inbox',
    config: { name: 'alpha', displayName: 'Alpha', kind: 'series', default_locale: 'en', locales: ['en'], roles: ['concierge'], plugins: [] },
  },
  {
    name: 'Recap_Panel',
    config: { name: 'alpha', displayName: 'Alpha', kind: 'series', default_locale: 'en', locales: ['en'], roles: ['archivist'], plugins: [] },
  },
  {
    name: 'Checkin_Panel',
    config: { name: 'alpha', displayName: 'Alpha', kind: 'program', default_locale: 'en', locales: ['en'], roles: [], plugins: [] },
  },
]

const FAILURES = [
  { code: 'organizer_token_required', status: 401 },
  { code: 'organizer_token_invalid', status: 403 },
] as const

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('organizer auth failure from a panel', () => {
  for (const panel of PANELS) {
    for (const failure of FAILURES) {
      it(`${failure.code} from ${panel.name} clears the token and shows the invalid-link screen`, async () => {
        server.use(
          http.get(`${BASE}/crew`, () => HttpResponse.json(panel.config)),
          http.all(`${BASE}/events/*`, () =>
            HttpResponse.json({ error: { code: failure.code } }, { status: failure.status }),
          ),
        )

        render(
          <MemoryRouter initialEntries={['/alpha/o/demo?t=some-token']}>
            <AppShell crews={CREWS} queryClient={createQueryClient()} />
          </MemoryRouter>,
        )

        const screenEl = await screen.findByTestId('token-gate-invalid')
        expect(screenEl.textContent).toContain('Organizer link is invalid')
        expect(sessionStorage.getItem('organizer_token:alpha')).toBeNull()
        expect(screen.queryByTestId('token-gate-needed')).toBeNull()
        // 9.8: no field to type a token, and a link to the attendee page.
        expect(screenEl.querySelector('input')).toBeNull()
        expect(screen.getByRole('link', { name: 'Open the attendee event page' }).getAttribute('href')).toBe('/alpha/e/demo')
      })
    }
  }
})
