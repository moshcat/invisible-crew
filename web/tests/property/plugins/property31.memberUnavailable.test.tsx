import { fireEvent, screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { t } from '../../../src/i18n/index.ts'
import type { RosterResponse } from '../../../src/lib/api/contractTypes.ts'
import { renderInCrew, TEST_BASE_URL, TEST_SLUG } from '../../support/safetyHarness.tsx'
import { server } from '../../support/server.ts'
import RosterPanel from '../../../src/plugins/RosterPanel.tsx'

// Feature: web, Property 31: Member-unavailable errors name the correct member
// **Validates: Requirements 14.10**

const DATES = ['2027-01-09', '2027-01-16']

const rosterArb = fc
  .tuple(
    fc.uniqueArray(fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 20 }), { minLength: 1, maxLength: 4 }),
    fc.nat(),
    fc.constantFrom('2027-01-09', '2027-01-16', '2027-02-20'),
  )
  .map(([names, pick, date]) => ({ names, index: pick % names.length, date }))

describe('Property 31: member_unavailable errors name the correct member', () => {
  it('shows the roster name of details.member_id and details.date', async () => {
    await fc.assert(
      fc.asyncProperty(rosterArb, async ({ names, index, date }) => {
        const members = names.map((name, i) => ({ id: `m${i}`, name, unavailable: [] as string[] }))
        const roster: RosterResponse = {
          role: 'mentor',
          members,
          assignments: DATES.map((d, i) => ({ date: d, member_id: members[i % members.length].id, swapped: false })),
          counts: {},
          balanced: true,
        }
        server.use(
          http.get(`${TEST_BASE_URL}/series/${TEST_SLUG}/roster`, () => HttpResponse.json(roster)),
          http.post(`${TEST_BASE_URL}/series/${TEST_SLUG}/roster/swap`, () =>
            HttpResponse.json({ error: { code: 'member_unavailable', details: { member_id: members[index].id, date } } }, { status: 422 }),
          ),
          http.post(`${TEST_BASE_URL}/series/${TEST_SLUG}/roster`, () =>
            HttpResponse.json({ error: { code: 'member_unavailable', details: { member_id: members[index].id, date } } }, { status: 422 }),
          ),
        )
        const { container, unmount } = renderInCrew(<RosterPanel config={{}} slug={TEST_SLUG} />)
        try {
          const [a, b] = await Promise.all([
            screen.findByLabelText(t('roster_panel.swap_date_a')),
            screen.findByLabelText(t('roster_panel.swap_date_b')),
          ])
          fireEvent.change(a, { target: { value: DATES[0] } })
          fireEvent.change(b, { target: { value: DATES[1] } })
          fireEvent.click(screen.getByRole('button', { name: t('roster_panel.swap_button') }))
          fireEvent.click(await screen.findByRole('button', { name: t('common.confirm') }))
          const expected = t('roster_panel.member_unavailable', { name: members[index].name, date })
          await waitFor(() => {
            const texts = Array.from(container.querySelectorAll('[role="alert"]')).map((el) => el.textContent)
            expect(texts).toContain(expected)
          })
        } finally {
          unmount()
        }
      }),
      { numRuns: 100 },
    )
  }, 180_000)
})
