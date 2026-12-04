// Feature: web, Property 15: Preview and draft payloads render every listed field verbatim (program draft portion)
// **Validates: Requirements 13.6**
//
// `uploadProgram` is mocked: the draft only comes from upload/correction responses, and
// multipart uploads hang under jsdom.
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { formatDate, formatDateTime } from '../../../../src/i18n/index.ts'
import { uploadProgram } from '../../../../src/lib/api/contractApi.ts'
import { buildProgram, phaseArbWith, renderPanel, showDraft, timezoneArb } from '../../../support/programPanelTestKit.tsx'

vi.mock('../../../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/lib/api/contractApi.ts')>()),
  uploadProgram: vi.fn(),
}))

describe('Property 15: program draft rendering', () => {
  it('renders every phase date and every session start, end, min_minutes and location', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(phaseArbWith(0, 3), { minLength: 1, maxLength: 3 }),
        timezoneArb,
        async (phases, timezone) => {
          const draft = buildProgram(phases, { timezone })
          vi.mocked(uploadProgram).mockResolvedValue(draft)
          const { container, unmount } = renderPanel()
          await showDraft(container)

          draft.phases.forEach((phase, p) => {
            const phaseEl = container.querySelector(`li[data-phase-index="${p}"]`) as HTMLElement
            const text = phaseEl.textContent ?? ''
            expect(text).toContain(phase.title)
            expect(text).toContain(formatDate(phase.start_date, timezone))
            expect(text).toContain(formatDate(phase.end_date, timezone))
            phase.sessions.forEach((session, s) => {
              const el = phaseEl.querySelector(`li[data-session-index="${s}"]`) as HTMLElement
              const sessionText = el.textContent ?? ''
              expect(sessionText).toContain(session.title)
              expect(sessionText).toContain(formatDateTime(session.start, timezone))
              expect(sessionText).toContain(formatDateTime(session.end, timezone))
              expect(sessionText).toContain(String(session.min_minutes))
              expect(sessionText).toContain(session.location)
            })
          })
          unmount()
        },
      ),
      { numRuns: 100 },
    )
  }, 120_000)
})
