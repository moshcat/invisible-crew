// Feature: web, Property 29: Confirm always sends the revision currently on screen
// **Validates: Requirements 13.13**
import { fireEvent, screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { t } from '../../../../src/i18n/index.ts'
import { postProgramConfirm, postProgramCorrection, uploadProgram } from '../../../../src/lib/api/contractApi.ts'
import { buildProgram, displayedRevision, markdownFile, renderPanel, selectFiles, showDraft, submitUpload } from '../../../support/programPanelTestKit.tsx'

vi.mock('../../../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/lib/api/contractApi.ts')>()),
  uploadProgram: vi.fn(),
  postProgramCorrection: vi.fn(),
  postProgramConfirm: vi.fn(),
}))

const revision = fc.integer({ min: 1, max: 1000 })
// Each step shows a new draft: a correction response, or a re-upload (optionally while the Confirm_Step is open).
const stepArb = fc.record({
  kind: fc.constantFrom('correct', 'reupload'),
  openConfirmFirst: fc.boolean(),
  revision,
})

describe('Property 29: confirm sends the displayed revision', () => {
  it('posts the revision on screen at the tap, whichever drafts arrived before', async () => {
    await fc.assert(
      fc.asyncProperty(revision, fc.array(stepArb, { maxLength: 4 }), async (firstRevision, steps) => {
        vi.mocked(uploadProgram).mockReset()
        vi.mocked(postProgramCorrection).mockReset()
        vi.mocked(postProgramConfirm).mockReset()
        vi.mocked(uploadProgram).mockResolvedValue(buildProgram([], { revision: firstRevision }))
        vi.mocked(postProgramConfirm).mockImplementation(async (_ctx, slug, body) => ({
          slug,
          status: 'confirmed',
          revision: body.revision,
          reminders_scheduled: 0,
        }))
        const { container, unmount } = renderPanel()
        await showDraft(container)
        let shown = firstRevision
        expect(displayedRevision(container)).toBe(shown)

        for (const step of steps) {
          if (step.openConfirmFirst) {
            fireEvent.click(screen.getByRole('button', { name: t('program_panel.confirm_button') }))
          }
          if (step.kind === 'correct') {
            // Opening the Confirm_Step disables the correction form; close it first.
            if (step.openConfirmFirst) {
              fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }))
            }
            vi.mocked(postProgramCorrection).mockResolvedValue(buildProgram([], { revision: step.revision }))
            fireEvent.change(container.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'fix' } })
            fireEvent.submit(container.querySelectorAll('form')[1])
          } else {
            vi.mocked(uploadProgram).mockResolvedValue(buildProgram([], { revision: step.revision }))
            await selectFiles(container, [markdownFile()])
            await submitUpload(container)
          }
          shown = step.revision
          await waitFor(() => expect(displayedRevision(container)).toBe(shown))
          // A new draft closes any open Confirm_Step.
          expect(screen.queryByRole('button', { name: t('program_panel.confirm_yes') })).toBeNull()
        }

        fireEvent.click(screen.getByRole('button', { name: t('program_panel.confirm_button') }))
        fireEvent.click(screen.getByRole('button', { name: t('program_panel.confirm_yes') }))
        await waitFor(() => expect(postProgramConfirm).toHaveBeenCalledTimes(1))
        expect(vi.mocked(postProgramConfirm).mock.calls[0][2]).toEqual({ revision: shown })
        unmount()
      }),
      { numRuns: 100 },
    )
  }, 300_000)
})
