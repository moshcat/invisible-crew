import { cleanup, fireEvent, screen } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { t, type MessageKey } from '../../../../src/i18n/index.ts'
import { KNOWN_FIELD_ERROR_CODES, mapFieldErrors } from '../../../../src/lib/validation/mapFieldErrors.ts'
import { BASE_URL, SLUG, fillSeriesForm, renderPanel } from '../../../support/groupCPanelHarness.tsx'
import { server } from '../../../support/server.ts'
import SeriesPanel from '../../../../src/pages/OrganizerDashboard/SeriesPanel.tsx'

// Feature: web, Property 14: Field-level validation errors map to the correct form field and message
// Validates: Requirements 12.9

/** Fields that the filled-in series form shows (weekly, ends after a count, one agenda row). */
const SHOWN_PATHS = [
  'slug',
  'title',
  'timezone',
  'location',
  'recurrence',
  'recurrence.freq',
  'recurrence.interval',
  'recurrence.weekdays',
  'recurrence.start_date',
  'recurrence.count',
  'start_time',
  'agenda',
  'agenda[0].title',
  'agenda[0].minutes',
  'agenda[0].min_minutes',
]
/** Paths with an input element named after the path. */
const INPUT_PATHS = SHOWN_PATHS.filter((p) => !['recurrence', 'recurrence.weekdays', 'agenda'].includes(p))
const UNKNOWN_PATHS = ['recurrence.until', 'reminders', 'reminders[0].template', 'agenda[1].title', 'status', 'x.y']

const pathArb = fc.oneof(
  fc.constantFrom(...SHOWN_PATHS),
  fc.constantFrom(...SHOWN_PATHS),
  fc.constantFrom(...UNKNOWN_PATHS),
  fc.stringMatching(/^[a-z]{3,8}$/),
)
// Unknown codes are prefixed so they never collide with a code that has its own message.
const codeArb = fc.oneof(
  fc.constantFrom(...KNOWN_FIELD_ERROR_CODES),
  fc.stringMatching(/^q[a-z_]{2,10}$/),
)
const fieldsArb = fc.array(fc.record({ path: pathArb, code: codeArb }), { minLength: 0, maxLength: 8 })

function messageFor(code: string): string {
  return KNOWN_FIELD_ERROR_CODES.includes(code)
    ? t(`field_errors.${code}` as MessageKey)
    : t('field_errors.generic')
}

describe('Property 14: validation_failed field errors map to the correct field and message', () => {
  it('shows the translated message at each known field and nothing on the others', { timeout: 300_000 }, async () => {
    await fc.assert(
      fc.asyncProperty(fieldsArb, async (fields) => {
        server.resetHandlers()
        server.use(
          http.post(`${BASE_URL}/series`, () =>
            HttpResponse.json({ error: { code: 'validation_failed', details: { fields } } }, { status: 422 }),
          ),
        )
        // A failed run must not leave its panel behind for the shrinking runs.
        cleanup()
        renderPanel(<SeriesPanel slug={SLUG} />)
        fillSeriesForm()
        fireEvent.click(screen.getByRole('button', { name: t('series_panel.preview_submit') }))
        // Either a field message or the page-level validation message appears.
        await screen.findByRole('alert').catch(() => null)
        await new Promise((resolve) => setTimeout(resolve, 20))

        // Oracle: the first entry per shown path.
        const expected = new Map<string, string>()
        for (const entry of fields) {
          if (SHOWN_PATHS.includes(entry.path) && !expected.has(entry.path)) expected.set(entry.path, entry.code)
        }
        expect(mapFieldErrors(fields, SHOWN_PATHS).byPath).toEqual(Object.fromEntries(expected))

        for (const path of INPUT_PATHS) {
          const input = document.querySelector(`[name="${path}"]`) as HTMLElement
          const code = expected.get(path)
          if (code === undefined) {
            expect(input.getAttribute('aria-invalid')).toBeNull()
            expect(input.getAttribute('aria-describedby') ?? '').not.toMatch(/error/)
          } else {
            expect(input.getAttribute('aria-invalid')).toBe('true')
            // aria-describedby may also name a hint; the error is the referenced `[data-field-error]` element.
            const describedBy = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
            const messageEl = describedBy
              .map((id) => document.getElementById(id))
              .find((el) => el?.hasAttribute('data-field-error'))
            expect(messageEl?.textContent).toBe(messageFor(code))
          }
        }
        // Group-level paths and totals: one message element per mapped path, no extras.
        const shownMessages = [...document.querySelectorAll('[data-field-error]')].map((el) => el.textContent)
        expect([...shownMessages].sort()).toEqual([...expected.values()].map(messageFor).sort())
        cleanup()
      }),
      { numRuns: 100 },
    )
  })
})
