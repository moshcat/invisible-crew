import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyLocale } from '../../../src/i18n/index.ts'
import { ApiError } from '../../../src/lib/api/apiClient.ts'
import ConfirmStep from '../../../src/components/ConfirmStep.tsx'
import ErrorBoundary from '../../../src/components/ErrorBoundary.tsx'
import ErrorState from '../../../src/components/ErrorState.tsx'
import LoadingState from '../../../src/components/LoadingState.tsx'

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('LoadingState', () => {
  it('shows the translated loading text in a status region', () => {
    render(<LoadingState />)
    expect(screen.getByRole('status').textContent).toBe('Loading…')
  })

  it('re-renders in the new locale', () => {
    render(<LoadingState />)
    act(() => applyLocale('id'))
    expect(screen.getByRole('status').textContent).toBe('Memuat…')
  })
})

describe('ErrorState', () => {
  it('shows the translated message for a code and calls onRetry', async () => {
    const onRetry = vi.fn()
    render(<ErrorState code="network_error" onRetry={onRetry} />)
    expect(screen.getByRole('alert').textContent).toContain(
      'Could not reach the server. Check your internet connection and try again.',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('shows the generic message, not the raw code, for an unknown code', () => {
    render(<ErrorState code="totally_new_code" />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('Something went wrong. Try again.')
    expect(alert.textContent).not.toContain('totally_new_code')
  })

  it('translates an ApiError and never shows its details', () => {
    const error = new ApiError('slug_taken', 409, { field: '<b>secret detail</b>' })
    render(<ErrorState error={error} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('This slug is already in use. Choose another one.')
    expect(alert.textContent).not.toContain('secret detail')
  })

  it('has no retry button without onRetry', () => {
    render(<ErrorState code="not_found" />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

function Boom(): never {
  throw new Error('render failed')
}

describe('ErrorBoundary', () => {
  it('contains a child failure and keeps the rest of the page rendering', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onError = vi.fn()
    render(
      <div>
        <p>sibling content</p>
        <ErrorBoundary onError={onError}>
          <Boom />
        </ErrorBoundary>
      </div>,
    )
    expect(screen.getByText('sibling content')).toBeDefined()
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong. Try again.')
    expect(screen.queryByText('render failed')).toBeNull()
    expect(onError).toHaveBeenCalledTimes(1)
    consoleError.mockRestore()
  })

  it('renders the children again after retry', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldThrow = true
    function Flaky() {
      if (shouldThrow) throw new Error('first render fails')
      return <p>recovered</p>
    }
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    )
    shouldThrow = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('recovered')).toBeDefined()
    consoleError.mockRestore()
  })
})

describe('ConfirmStep', () => {
  function renderStep(overrides: { pending?: boolean } = {}) {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <ConfirmStep titleKey="crew_picker.title" onConfirm={onConfirm} onCancel={onCancel} {...overrides}>
        <p>3 reminders will be sent.</p>
      </ConfirmStep>,
    )
    return { onConfirm, onCancel }
  }

  it('shows the title and summary and calls nothing until a button is pressed', () => {
    const { onConfirm, onCancel } = renderStep()
    expect(screen.getByRole('region', { name: 'Choose a crew' })).toBeDefined()
    expect(screen.getByText('3 reminders will be sent.')).toBeDefined()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('calls onConfirm only on yes and onCancel only on cancel', async () => {
    const { onConfirm, onCancel } = renderStep()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Yes, continue' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('gives cancel and yes the same size and prominence, with 44 px tap targets', () => {
    renderStep()
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    const yes = screen.getByRole('button', { name: 'Yes, continue' })
    expect(cancel.className).toBe(yes.className)
    expect(yes.className).toContain('min-h-11')
    expect(yes.className).toContain('min-w-11')
    expect(yes.className).toContain('focus-visible:ring-2')
  })

  it('moves focus to the heading and is operable by keyboard', async () => {
    const { onConfirm } = renderStep()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Choose a crew' }))
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('does not send while a request is pending', async () => {
    const { onConfirm } = renderStep({ pending: true })
    await userEvent.click(screen.getByRole('button', { name: 'Yes, continue' }))
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
