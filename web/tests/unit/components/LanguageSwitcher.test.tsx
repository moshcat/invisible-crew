import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyLocale, getLocale, LOCALE_STORAGE_KEY } from '../../../src/i18n/index.ts'
import { LanguageSwitcher } from '../../../src/components/LanguageSwitcher.tsx'
import { languageSwitcherOptions } from '../../../src/components/languageSwitcherOptions.ts'

function optionValues(): string[] {
  return screen.getAllByRole('option').map((option) => (option as HTMLOptionElement).value)
}

describe('languageSwitcherOptions', () => {
  it('offers id and en while no Crew_Config is loaded', () => {
    expect(languageSwitcherOptions(null)).toEqual(['id', 'en'])
    expect(languageSwitcherOptions(undefined)).toEqual(['id', 'en'])
  })

  it("offers only the crew's locales, in order", () => {
    expect(languageSwitcherOptions(['en'])).toEqual(['en'])
    expect(languageSwitcherOptions(['en', 'id'])).toEqual(['en', 'id'])
  })

  it('drops unsupported and duplicate entries, never returning an empty list', () => {
    expect(languageSwitcherOptions(['fr', 'id', 'id'])).toEqual(['id'])
    expect(languageSwitcherOptions([])).toEqual(['id', 'en'])
  })
})

describe('LanguageSwitcher', () => {
  beforeEach(() => {
    act(() => applyLocale('id'))
  })

  it('shows a visible label and both locales before the Crew_Config loads', () => {
    render(<LanguageSwitcher />)
    expect(screen.getByText('Bahasa')).toBeDefined()
    expect(screen.getByRole('combobox', { name: 'Bahasa' })).toBeDefined()
    expect(optionValues()).toEqual(['id', 'en'])
  })

  it("offers only the crew's locales once the Crew_Config is loaded", () => {
    render(<LanguageSwitcher crew={{ default_locale: 'id', locales: ['id'] }} />)
    expect(optionValues()).toEqual(['id'])
  })

  it('saves the choice and applies it without a reload', async () => {
    render(<LanguageSwitcher />)
    await userEvent.selectOptions(screen.getByRole('combobox'), 'en')
    expect(getLocale()).toBe('en')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeDefined()
  })
})
