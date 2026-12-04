// Feature: web, Property 30: Upload and part-index errors name the correct file, and parse errors leave local state untouched
// **Validates: Requirements 13.16, 13.17**
import { fireEvent, screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { t } from '../../../../src/i18n/index.ts'
import { ApiError } from '../../../../src/lib/api/apiClient.ts'
import { postProgramCorrection, uploadProgram } from '../../../../src/lib/api/contractApi.ts'
import { buildProgram, phaseArbWith, plainText, renderPanel, selectFiles, showDraft, submitUpload } from '../../../support/programPanelTestKit.tsx'

vi.mock('../../../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/lib/api/contractApi.ts')>()),
  uploadProgram: vi.fn(),
  postProgramCorrection: vi.fn(),
}))

// 1 to 5 valid files with unique names: `<index>-<word>.md`, so no name contains another.
const filesArb = fc
  .array(fc.stringMatching(/^[a-z]{1,6}$/), { minLength: 1, maxLength: 5 })
  .map((words) => words.map((w, i) => new File(['x'], `${i}-${w}.md`, { type: 'text/markdown' })))

const partIndexArb = fc.oneof(
  fc.integer({ min: -3, max: 8 }),
  fc.constantFrom(undefined, null, 1.5, '1', Number.NaN),
)

describe('Property 30: errors name the right file', () => {
  it('names exactly the file at part_index when it is in range, and no file otherwise', async () => {
    await fc.assert(
      fc.asyncProperty(
        filesArb,
        fc.constantFrom('file_type_unsupported', 'file_too_large'),
        partIndexArb,
        async (files, code, partIndex) => {
          const details = partIndex === undefined ? {} : { part_index: partIndex }
          vi.mocked(uploadProgram).mockRejectedValue(new ApiError(code, code === 'file_too_large' ? 413 : 415, details))
          const { container, unmount } = renderPanel()
          await selectFiles(container, files)
          await submitUpload(container)
          const alert = await screen.findByRole('alert')
          const inRange = typeof partIndex === 'number' && Number.isInteger(partIndex) && partIndex >= 0 && partIndex < files.length
          const text = alert.textContent ?? ''
          if (inRange) {
            expect(text).toContain(t('program_panel.error_file', { name: files[partIndex].name }))
            files.forEach((f, i) => {
              if (i !== partIndex) expect(text).not.toContain(f.name)
            })
          } else {
            files.forEach((f) => expect(text).not.toContain(f.name))
            expect(text).not.toContain(t('program_panel.error_file', { name: '' }))
          }
          unmount()
        },
      ),
      { numRuns: 100 },
    )
  }, 120_000)

  it('keeps the draft and the correction text after parse_failed or agent_unavailable', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(phaseArbWith(0, 2), { minLength: 1, maxLength: 2 }),
        fc.integer({ min: 1, max: 500 }),
        fc.string({ minLength: 1, maxLength: 80 }).filter((s) => s.trim() !== '' && !s.includes('\r')),
        fc.constantFrom('parse_failed', 'agent_unavailable'),
        plainText,
        async (phases, revision, correction, code, title) => {
          vi.mocked(uploadProgram).mockResolvedValue(buildProgram(phases, { revision, title }))
          vi.mocked(postProgramCorrection).mockRejectedValue(new ApiError(code, code === 'parse_failed' ? 422 : 503))
          const { container, unmount } = renderPanel()
          await showDraft(container)
          const draftBefore = (container.querySelector('[data-revision]') as HTMLElement).outerHTML

          const textarea = container.querySelector('textarea') as HTMLTextAreaElement
          fireEvent.change(textarea, { target: { value: correction } })
          fireEvent.submit(container.querySelectorAll('form')[1])
          await waitFor(() => expect(postProgramCorrection).toHaveBeenCalled())
          await screen.findByRole('alert')

          expect(container.querySelector('textarea')?.value).toBe(correction)
          expect((container.querySelector('[data-revision]') as HTMLElement).outerHTML).toBe(draftBefore)
          vi.mocked(postProgramCorrection).mockClear()
          unmount()
        },
      ),
      { numRuns: 100 },
    )
  }, 120_000)
})
