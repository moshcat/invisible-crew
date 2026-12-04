import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, it } from 'vitest'
import { formatTime, t } from '../../../../src/i18n/index.ts'
import type { DelayPlan, DelayPreview } from '../../../../src/lib/api/contractTypes.ts'
import { BASE_URL, SLUG, renderPanel } from '../../../support/groupCPanelHarness.tsx'
import { server } from '../../../support/server.ts'
import DelayPanel from '../../../../src/pages/OrganizerDashboard/DelayPanel.tsx'

// Feature: web, Property 15: Preview and draft payloads render every listed field verbatim
// (delay preview portion). Validates: Requirements 10.5

type Stamp = { hh: number; mm: number; offset: string }

const stampArb: fc.Arbitrary<Stamp> = fc.record({
  hh: fc.integer({ min: 0, max: 23 }),
  mm: fc.integer({ min: 0, max: 59 }),
  offset: fc.constantFrom('+08:00', '+07:00', '-05:00', '+05:30'),
})

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (s: Stamp) => `2027-01-16T${pad(s.hh)}:${pad(s.mm)}:00${s.offset}`
/** The time of day as written in the string, which is what the panel shows. */
const shown = (s: Stamp) => formatTime(`2027-01-16T${pad(s.hh)}:${pad(s.mm)}:00.000Z`, 'UTC', 'en')

const wordArb = fc.stringMatching(/^[A-Za-z]{3,10}$/)

type PlanSrc = { starts: Stamp[]; ends: Stamp[]; endsAt: Stamp; overrun: number }

const planArb = (n: number): fc.Arbitrary<PlanSrc> =>
  fc.record({
    starts: fc.array(stampArb, { minLength: n, maxLength: n }),
    ends: fc.array(stampArb, { minLength: n, maxLength: n }),
    endsAt: stampArb,
    overrun: fc.integer({ min: 0, max: 600 }),
  })

const payloadArb = fc
  .uniqueArray(fc.stringMatching(/^[a-z0-9]{4,10}$/), { minLength: 1, maxLength: 4 })
  .chain((ids) =>
    fc.record({
      ids: fc.constant(ids),
      titles: fc.array(wordArb, { minLength: ids.length, maxLength: ids.length }),
      before: planArb(ids.length),
      shift: planArb(ids.length),
      compress: planArb(ids.length),
    }),
  )

describe('Property 15 (delay preview): DelayPanel renders every listed field verbatim', () => {
  it('shows id, start and end of every session and each plan total', { timeout: 120_000 }, async () => {
    await fc.assert(
      fc.asyncProperty(payloadArb, async (p) => {
        const toPlan = (src: PlanSrc): DelayPlan => ({
          sessions: p.ids.map((id, i) => ({ id, start: iso(src.starts[i]), end: iso(src.ends[i]) })),
          ends_at: iso(src.endsAt),
          overrun_minutes: src.overrun,
        })
        const preview: DelayPreview = {
          minutes: 15,
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
          remaining: p.ids.map((id, i) => ({
            id,
            title: p.titles[i],
            start: iso(p.before.starts[i]),
            end: iso(p.before.ends[i]),
            min_minutes: 10,
          })),
          shift: toPlan(p.shift),
          compress: toPlan(p.compress),
        }
        server.resetHandlers()
        server.use(http.post(`${BASE_URL}/events/${SLUG}/delay`, () => HttpResponse.json(preview)))

        renderPanel(<DelayPanel slug={SLUG} />)
        fireEvent.change(screen.getByLabelText(t('delay.minutes_label')), { target: { value: '15' } })
        fireEvent.click(screen.getByRole('button', { name: t('delay.submit') }))
        await screen.findByRole('timer')

        for (const name of ['shift', 'compress'] as const) {
          const card = document.querySelector<HTMLElement>(`article[data-plan="${name}"]`)
          if (card === null) throw new Error(`no card for ${name}`)
          const plan = preview[name]
          const src = name === 'shift' ? p.shift : p.compress
          p.ids.forEach((id, i) => {
            const item = card.querySelector<HTMLElement>(`li[data-session-id="${id}"]`)
            if (item === null) throw new Error(`session ${id} missing in ${name}`)
            const times = item.querySelectorAll('time')
            if (times.length !== 2) throw new Error('expected two time elements')
            if (times[0].getAttribute('datetime') !== plan.sessions[i].start) throw new Error(`start of ${id}`)
            if (times[1].getAttribute('datetime') !== plan.sessions[i].end) throw new Error(`end of ${id}`)
            if (times[0].textContent !== shown(src.starts[i])) throw new Error(`start text of ${id}`)
            if (times[1].textContent !== shown(src.ends[i])) throw new Error(`end text of ${id}`)
            // The "before" times and title of the matching remaining session.
            const text = item.textContent ?? ''
            const was = t('delay.session_was', { start: shown(p.before.starts[i]), end: shown(p.before.ends[i]) })
            if (!text.includes(p.titles[i])) throw new Error(`title of ${id}`)
            if (!text.includes(was)) throw new Error(`remaining times of ${id}`)
          })
          const endsAt = card.querySelector('dl time')
          if (endsAt?.getAttribute('datetime') !== plan.ends_at) throw new Error(`ends_at of ${name}`)
          if (endsAt.textContent !== shown(src.endsAt)) throw new Error(`ends_at text of ${name}`)
          const overrun = card.querySelector('[data-overrun-minutes]')
          if (overrun?.getAttribute('data-overrun-minutes') !== String(plan.overrun_minutes)) {
            throw new Error(`overrun_minutes of ${name}`)
          }
          if (!within(card as HTMLElement).getByText(t('delay.minutes_value', { minutes: plan.overrun_minutes }))) {
            throw new Error(`overrun text of ${name}`)
          }
        }
        cleanup()
      }),
      { numRuns: 100 },
    )
  })
})
