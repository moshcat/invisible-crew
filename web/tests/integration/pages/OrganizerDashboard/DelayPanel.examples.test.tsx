import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { t, translateError } from '../../../../src/i18n/index.ts'
import type { DelayPreview } from '../../../../src/lib/api/contractTypes.ts'
import { BASE_URL, SLUG, renderPanel } from '../../../support/groupCPanelHarness.tsx'
import { server } from '../../../support/server.ts'
import DelayPanel from '../../../../src/pages/OrganizerDashboard/DelayPanel.tsx'

// Example tests for the Delay_Panel (task 9.3). Requirements 10.7, 10.11, 10.12, 22.11.

function previewAt(expiresInMs: number): DelayPreview {
  const plan = {
    sessions: [{ id: 's1', start: '2027-01-16T09:30:00+08:00', end: '2027-01-16T10:15:00+08:00' }],
    ends_at: '2027-01-16T10:15:00+08:00',
    overrun_minutes: 0,
  }
  return {
    minutes: 15,
    expires_at: new Date(Date.now() + expiresInMs).toISOString(),
    remaining: [{ id: 's1', title: 'Materi', start: '2027-01-16T09:15:00+08:00', end: '2027-01-16T10:00:00+08:00', min_minutes: 35 }],
    shift: plan,
    compress: { ...plan, overrun_minutes: 5 },
  }
}

type Calls = { previews: unknown[]; applies: unknown[] }

function mockDelay(options: { expiresInMs?: number; applyResponse?: () => Response } = {}): Calls {
  const calls: Calls = { previews: [], applies: [] }
  server.use(
    http.post(`${BASE_URL}/events/${SLUG}/delay`, async ({ request }) => {
      calls.previews.push(await request.json())
      return HttpResponse.json(previewAt(options.expiresInMs ?? 600_000))
    }),
    http.post(`${BASE_URL}/events/${SLUG}/delay/apply`, async ({ request }) => {
      calls.applies.push(await request.json())
      if (options.applyResponse !== undefined) return options.applyResponse()
      return HttpResponse.json({
        applied: { minutes: 15, plan: 'shift', applied_at: '2027-01-16T09:20:00+08:00' },
        sessions: [],
        reminders_rescheduled: 2,
        notice: { template: 'delay_notice', text: 'Delayed by 15 minutes', announcement_id: 'a1' },
      })
    }),
  )
  return calls
}

async function showPreview() {
  renderPanel(<DelayPanel slug={SLUG} />)
  fireEvent.change(screen.getByLabelText(t('delay.minutes_label')), { target: { value: '15' } })
  fireEvent.click(screen.getByRole('button', { name: t('delay.submit') }))
  await screen.findByRole('heading', { name: t('delay.preview_heading', { minutes: 15 }) })
}

const applyButton = (plan: 'Shift' | 'Compress') => screen.getByRole('button', { name: `Apply ${plan}` })

describe('Delay_Panel examples', () => {
  it('sends no apply request until the Organizer taps yes in the Confirm_Step', async () => {
    const calls = mockDelay()
    await showPreview()
    expect(calls.previews).toEqual([{ minutes: 15 }])
    expect(calls.applies).toHaveLength(0)

    fireEvent.click(applyButton('Shift'))
    await screen.findByRole('heading', { name: t('delay.confirm_title') })
    expect(calls.applies).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }))
    expect(screen.queryByRole('heading', { name: t('delay.confirm_title') })).toBeNull()
    expect(calls.applies).toHaveLength(0)

    fireEvent.click(applyButton('Compress'))
    await screen.findByRole('heading', { name: t('delay.confirm_title') })
    fireEvent.click(screen.getByRole('button', { name: t('delay.confirm_yes') }))
    await screen.findByText(t('delay.applied_heading'))
    expect(calls.applies).toEqual([{ plan: 'compress' }])
    expect(screen.getByText('Delayed by 15 minutes')).toBeDefined()
  })

  it('counts down to expires_at, then hides the apply buttons and offers a new preview', async () => {
    const calls = mockDelay({ expiresInMs: 2_000 })
    await showPreview()
    expect(screen.getByRole('timer')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Apply Shift' })).toBeDefined()

    await screen.findByText(t('delay.expired'), {}, { timeout: 5_000 })
    expect(screen.queryByRole('timer')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Apply / })).toBeNull()
    expect(calls.applies).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: t('delay.new_preview') }))
    await waitFor(() => expect(calls.previews).toHaveLength(2))
    expect(calls.previews[1]).toEqual({ minutes: 15 })
  })

  it.each(['delay_preview_stale', 'no_pending_delay'])(
    'on %s after apply, shows the message and offers a new preview of the same minutes',
    async (code) => {
      const calls = mockDelay({
        applyResponse: () => HttpResponse.json({ error: { code } }, { status: 409 }),
      })
      await showPreview()
      fireEvent.click(applyButton('Shift'))
      await screen.findByRole('heading', { name: t('delay.confirm_title') })
      fireEvent.click(screen.getByRole('button', { name: t('delay.confirm_yes') }))

      await screen.findByText(translateError(code))
      expect(calls.applies).toEqual([{ plan: 'shift' }])
      // The stale preview cannot be applied again.
      expect(screen.queryByRole('heading', { name: t('delay.confirm_title') })).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: t('delay.new_preview') }))
      await waitFor(() => expect(calls.previews).toHaveLength(2))
      expect(calls.previews[1]).toEqual({ minutes: 15 })
      await screen.findByRole('timer')
      expect(calls.applies).toHaveLength(1)
    },
  )
})
