// Example: revision_mismatch discards the Confirm_Step and shows current_revision.
// **Validates: Requirements 13.15, 22.12**
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { t, translateError } from '../../../../src/i18n/index.ts'
import { ApiError } from '../../../../src/lib/api/apiClient.ts'
import { postProgramConfirm, uploadProgram } from '../../../../src/lib/api/contractApi.ts'
import { buildProgram, renderPanel, showDraft } from '../../../support/programPanelTestKit.tsx'

vi.mock('../../../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/lib/api/contractApi.ts')>()),
  uploadProgram: vi.fn(),
  postProgramConfirm: vi.fn(),
}))

describe('revision_mismatch on confirm', () => {
  it('closes the Confirm_Step and shows the current revision from the error', async () => {
    vi.mocked(uploadProgram).mockResolvedValue(buildProgram([], { revision: 2 }))
    vi.mocked(postProgramConfirm).mockRejectedValue(new ApiError('revision_mismatch', 409, { current_revision: 5 }))
    const { container } = renderPanel()
    await showDraft(container)

    fireEvent.click(screen.getByRole('button', { name: t('program_panel.confirm_button') }))
    fireEvent.click(screen.getByRole('button', { name: t('program_panel.confirm_yes') }))

    const alert = await screen.findByRole('alert')
    expect(vi.mocked(postProgramConfirm).mock.calls[0][2]).toEqual({ revision: 2 })
    expect(alert.textContent).toContain(translateError('revision_mismatch'))
    expect(alert.textContent).toContain(t('program_panel.revision_changed', { current_revision: 5 }))
    // The Confirm_Step is gone; the organizer must open a fresh one.
    expect(screen.queryByRole('button', { name: t('program_panel.confirm_yes') })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: t('program_panel.confirm_button') })).toBeDefined())
  })
})
