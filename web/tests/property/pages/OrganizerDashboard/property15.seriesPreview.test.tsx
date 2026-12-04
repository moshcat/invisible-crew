import { cleanup, fireEvent, screen } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, it } from 'vitest'
import { formatNumber, t } from '../../../../src/i18n/index.ts'
import type { CreateSeriesPreviewResponse } from '../../../../src/lib/api/contractTypes.ts'
import { BASE_URL, SLUG, fillSeriesForm, renderPanel } from '../../../support/groupCPanelHarness.tsx'
import { server } from '../../../support/server.ts'
import SeriesPanel from '../../../../src/pages/OrganizerDashboard/SeriesPanel.tsx'

// Feature: web, Property 15: Preview and draft payloads render every listed field verbatim
// (series preview portion). Validates: Requirements 12.5

const pad = (n: number) => String(n).padStart(2, '0')

type Local = { y: number; m: number; d: number; hh: number; mm: number }
const localArb: fc.Arbitrary<Local> = fc.record({
  y: fc.integer({ min: 2027, max: 2030 }),
  m: fc.integer({ min: 1, max: 12 }),
  d: fc.integer({ min: 1, max: 28 }),
  hh: fc.integer({ min: 0, max: 23 }),
  mm: fc.integer({ min: 0, max: 59 }),
})
const dateOf = (l: Local) => `${l.y}-${pad(l.m)}-${pad(l.d)}`
const isoOf = (l: Local) => `${dateOf(l)}T${pad(l.hh)}:${pad(l.mm)}:00+08:00`
const clock = (l: Local) => `${pad(l.hh)}:${pad(l.mm)}`

const textArb = fc.stringMatching(/^[A-Za-z]{2,8}( [A-Za-z]{2,8}){0,3}$/)

const payloadArb = fc.record({
  occurrences: fc.uniqueArray(fc.record({ day: localArb, end: localArb }), {
    minLength: 1,
    maxLength: 5,
    selector: (o) => dateOf(o.day),
  }),
  reminders: fc.array(fc.record({ at: localArb, text: textArb }), { minLength: 0, maxLength: 5 }),
  occurrenceCount: fc.integer({ min: 0, max: 5000 }),
  reminderCount: fc.integer({ min: 0, max: 5000 }),
})

describe('Property 15 (series preview): SeriesPanel renders every listed field verbatim', () => {
  it('shows each occurrence, each reminder, both totals and the not-scheduled notice', { timeout: 180_000 }, async () => {
    await fc.assert(
      fc.asyncProperty(payloadArb, async (p) => {
        const response: CreateSeriesPreviewResponse = {
          confirmed: false,
          series: {
            slug: 'kelas-baru',
            title: 'Kelas Baru',
            timezone: 'Asia/Makassar',
            location: 'Lab 1',
            recurrence: { freq: 'weekly', interval: 1, weekdays: ['mon'], start_date: '2027-03-01', until: null, count: 4 },
            start_time: '09:00',
            agenda: [{ title: 'Materi', minutes: 60, min_minutes: 60 }],
            exceptions: [],
            occurrences: p.occurrences.map((o) => ({
              date: dateOf(o.day),
              start: isoOf(o.day),
              end: isoOf(o.end),
              moved_from: null,
            })),
            occurrence_count: p.occurrenceCount,
          },
          reminders: p.reminders.map((r) => ({
            template: 'reminder_day_before',
            send_at: isoOf(r.at),
            occurrence_date: dateOf(r.at),
            text: r.text,
          })),
          reminder_count: p.reminderCount,
        }
        server.resetHandlers()
        server.use(http.post(`${BASE_URL}/series`, () => HttpResponse.json(response)))

        renderPanel(<SeriesPanel slug={SLUG} />)
        fillSeriesForm()
        fireEvent.click(screen.getByRole('button', { name: t('series_panel.preview_submit') }))
        await screen.findByText(t('series_panel.not_scheduled'))

        const preview = document.querySelector('[data-preview="series"]')
        if (preview === null) throw new Error('no series preview')
        for (const o of p.occurrences) {
          const item = preview.querySelector(`li[data-occurrence="${dateOf(o.day)}"]`)
          if (item === null) throw new Error(`occurrence ${dateOf(o.day)} missing`)
          const times = item.querySelectorAll('time')
          if (times[0].getAttribute('datetime') !== dateOf(o.day)) throw new Error('date')
          if (times[1].getAttribute('datetime') !== isoOf(o.day) || times[1].textContent !== clock(o.day)) {
            throw new Error(`start of ${dateOf(o.day)}`)
          }
          if (times[2].getAttribute('datetime') !== isoOf(o.end) || times[2].textContent !== clock(o.end)) {
            throw new Error(`end of ${dateOf(o.day)}`)
          }
        }
        const sendTimes = [...preview.querySelectorAll('ul time')]
        if (sendTimes.length !== p.reminders.length) throw new Error('reminder count shown')
        p.reminders.forEach((r, i) => {
          const li = preview.querySelectorAll('ul > li')[i]
          if (sendTimes[i].getAttribute('datetime') !== isoOf(r.at)) throw new Error(`send_at ${i}`)
          if (!(sendTimes[i].textContent ?? '').endsWith(clock(r.at))) throw new Error(`send_at text ${i}`)
          if (!(li.textContent ?? '').includes(r.text)) throw new Error(`text ${i}`)
        })
        const occTotal = preview.querySelector('[data-count="occurrences"]')?.textContent
        if (occTotal !== t('series_panel.occurrence_count', { count: formatNumber(p.occurrenceCount) })) {
          throw new Error('occurrence_count')
        }
        const remTotal = preview.querySelector('[data-count="reminders"]')?.textContent
        if (remTotal !== t('series_panel.reminder_count', { count: formatNumber(p.reminderCount) })) {
          throw new Error('reminder_count')
        }
        cleanup()
      }),
      { numRuns: 100 },
    )
  })
})
