import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { t } from '../../../../src/i18n/index.ts'
import { BASE_URL, SLUG, fillSeriesForm, renderPanel, setField } from '../../../support/groupCPanelHarness.tsx'
import { server } from '../../../support/server.ts'
import SeriesPanel from '../../../../src/pages/OrganizerDashboard/SeriesPanel.tsx'

// Feature: web, Property 13: Confirm is only sent for the most recently previewed values
// Validates: Requirements 12.7, 12.8, 12.13

const SERIES_YES = () => screen.queryByRole('button', { name: t('series_panel.confirm_yes') })
const EXC_YES = () => screen.queryByRole('button', { name: t('series_panel.exception_confirm_yes') })

const EXC_DATES = ['2027-01-23', '2027-01-30', '2027-02-06']
const EXC_TARGETS = ['2027-02-07T09:00:00+08:00', '2027-02-08T10:00:00+08:00']

type SeriesOp =
  | { kind: 'title'; value: string }
  | { kind: 'count'; value: number }
  | { kind: 'preview' }
  | { kind: 'confirm' }

const seriesOpArb: fc.Arbitrary<SeriesOp> = fc.oneof(
  fc.record({ kind: fc.constant('title' as const), value: fc.stringMatching(/^[A-Za-z]{3,10}$/) }),
  fc.record({ kind: fc.constant('count' as const), value: fc.integer({ min: 1, max: 9 }) }),
  fc.constant({ kind: 'preview' as const }),
  fc.constant({ kind: 'preview' as const }),
  fc.constant({ kind: 'confirm' as const }),
  fc.constant({ kind: 'confirm' as const }),
)

type SeriesSnap = { title: string; count: string }

describe('Property 13: confirm is only sent for the most recently previewed values', () => {
  it('series form: every confirm request carries the last previewed values, and edits disable confirming', { timeout: 300_000 }, async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(seriesOpArb, { minLength: 1, maxLength: 12 }), async (ops) => {
        const previews: Record<string, unknown>[] = []
        const confirms: Record<string, unknown>[] = []
        server.resetHandlers()
        server.use(
          http.post(`${BASE_URL}/series`, async ({ request }) => {
            const body = (await request.json()) as Record<string, unknown> & { confirm: boolean }
            ;(body.confirm ? confirms : previews).push(body)
            const series = {
              ...body,
              exceptions: [],
              occurrences: [],
              occurrence_count: 0,
              agenda: [],
            }
            return body.confirm
              ? HttpResponse.json({ confirmed: true, series, reminder_count: 0 }, { status: 201 })
              : HttpResponse.json({ confirmed: false, series, reminders: [], reminder_count: 0 })
          }),
        )
        renderPanel(<SeriesPanel slug={SLUG} />)
        fillSeriesForm()
        const cur: SeriesSnap = { title: 'Kelas Baru', count: '4' }
        let lastOk: SeriesSnap | null = null
        let editedSince = false
        let expectedConfirms = 0

        for (const op of ops) {
          if (op.kind === 'title' || op.kind === 'count') {
            const next = op.kind === 'title' ? op.value : String(op.value)
            if (next === cur[op.kind]) continue
            cur[op.kind] = next
            setField(op.kind === 'title' ? 'title' : 'recurrence.count', next)
            editedSince = true
          } else if (op.kind === 'preview') {
            const before = previews.length
            fireEvent.click(screen.getByRole('button', { name: t('series_panel.preview_submit') }))
            await waitFor(() => expect(previews.length).toBe(before + 1))
            await screen.findByRole('button', { name: t('series_panel.confirm_yes') })
            lastOk = { ...cur }
            editedSince = false
          } else {
            const yes = SERIES_YES()
            if (yes === null) continue
            fireEvent.click(yes)
            expectedConfirms += 1
            await waitFor(() => expect(confirms.length).toBe(expectedConfirms))
            await waitFor(() => expect(SERIES_YES()).toBeNull())
            lastOk = null
          }
          // Invariant: the yes button exists only for the most recently previewed values.
          if (SERIES_YES() !== null) {
            expect(editedSince).toBe(false)
            expect(lastOk).toEqual(cur)
          }
          if (editedSince) expect(SERIES_YES()).toBeNull()
        }
        // No confirm request was sent for anything but a previewed value set.
        for (const body of confirms) {
          const match = previews.some(
            (p) => JSON.stringify({ ...p, confirm: true }) === JSON.stringify(body),
          )
          expect(match).toBe(true)
        }
        cleanup()
      }),
      { numRuns: 100 },
    )
  })

  type ExcOp =
    | { kind: 'date'; value: string }
    | { kind: 'action'; value: 'skip' | 'move' }
    | { kind: 'to'; value: string }
    | { kind: 'preview' }
    | { kind: 'confirm' }

  const excOpArb: fc.Arbitrary<ExcOp> = fc.oneof(
    fc.record({ kind: fc.constant('date' as const), value: fc.constantFrom(...EXC_DATES) }),
    fc.record({ kind: fc.constant('action' as const), value: fc.constantFrom('skip' as const, 'move' as const) }),
    fc.record({ kind: fc.constant('to' as const), value: fc.constantFrom(...EXC_TARGETS) }),
    fc.constant({ kind: 'preview' as const }),
    fc.constant({ kind: 'preview' as const }),
    fc.constant({ kind: 'confirm' as const }),
    fc.constant({ kind: 'confirm' as const }),
  )

  it('exception form: every confirm request carries the last previewed values, and edits disable confirming', { timeout: 300_000 }, async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(excOpArb, { minLength: 1, maxLength: 12 }), async (ops) => {
        const previews: Record<string, unknown>[] = []
        const confirms: Record<string, unknown>[] = []
        server.resetHandlers()
        server.use(
          http.post(`${BASE_URL}/series/${SLUG}/exceptions`, async ({ request }) => {
            const body = (await request.json()) as { date: string; action: string; to?: string; confirm: boolean }
            ;(body.confirm ? confirms : previews).push(body)
            return HttpResponse.json(
              {
                confirmed: body.confirm,
                exception: { date: body.date, action: body.action, to: body.to ?? null },
                occurrence: null,
                reminders_cancelled: 0,
                reminders_scheduled: 0,
                notice: null,
              },
              { status: body.confirm ? 201 : 200 },
            )
          }),
        )
        renderPanel(<SeriesPanel slug={SLUG} />)
        const cur = { date: '', action: '' as '' | 'skip' | 'move', to: '' }
        // The exception form is the second form of the panel.
        const dateInput = () => document.querySelector<HTMLInputElement>('input[name="date"]') as HTMLInputElement
        const radio = (value: string) =>
          document.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"][name$="-action"]`) as HTMLInputElement
        const submit = () => screen.getByRole('button', { name: t('series_panel.exception_submit') })
        const effective = () => ({ date: cur.date, action: cur.action, to: cur.action === 'move' ? cur.to : null })
        let lastOk: ReturnType<typeof effective> | null = null
        let editedSince = false
        let expectedConfirms = 0

        for (const op of ops) {
          if (op.kind === 'date') {
            if (cur.date === op.value) continue
            cur.date = op.value
            fireEvent.change(dateInput(), { target: { value: op.value } })
            editedSince = true
          } else if (op.kind === 'action') {
            if (cur.action === op.value) continue
            cur.action = op.value
            fireEvent.click(radio(op.value))
            editedSince = true
          } else if (op.kind === 'to') {
            if (cur.action !== 'move' || cur.to === op.value) continue
            cur.to = op.value
            fireEvent.change(document.querySelector('input[name="to"]') as HTMLInputElement, {
              target: { value: op.value },
            })
            editedSince = true
          } else if (op.kind === 'preview') {
            const valid = cur.date !== '' && cur.action !== '' && (cur.action === 'skip' || cur.to !== '')
            const before = previews.length
            fireEvent.click(submit())
            if (valid) {
              await waitFor(() => expect(previews.length).toBe(before + 1))
              await screen.findByRole('button', { name: t('series_panel.exception_confirm_yes') })
              lastOk = effective()
              editedSince = false
            } else {
              // Client-side validation stops the request.
              await new Promise((resolve) => setTimeout(resolve, 5))
              expect(previews.length).toBe(before)
            }
          } else {
            const yes = EXC_YES()
            if (yes === null) continue
            fireEvent.click(yes)
            expectedConfirms += 1
            await waitFor(() => expect(confirms.length).toBe(expectedConfirms))
            await waitFor(() => expect(EXC_YES()).toBeNull())
            lastOk = null
          }
          if (EXC_YES() !== null) {
            expect(editedSince).toBe(false)
            expect(lastOk).toEqual(effective())
          }
          if (editedSince) expect(EXC_YES()).toBeNull()
        }
        for (const body of confirms) {
          expect(previews.some((p) => JSON.stringify({ ...p, confirm: true }) === JSON.stringify(body))).toBe(true)
        }
        cleanup()
      }),
      { numRuns: 100 },
    )
  })
})
