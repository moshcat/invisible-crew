// Feature: web, Property 5: Language switcher options match the crew's locales.
// For any crew `locales` list that is a non-empty subset of ['id', 'en'], the
// Language_Switcher offers exactly those locales, in the order given, and no others.
// **Validates: Requirements 2.7**

import { describe, expect, it } from 'vitest'
import { cleanup, render, within } from '@testing-library/react'
import fc from 'fast-check'
import type { Locale } from '../../../src/i18n/index.ts'
import { LanguageSwitcher } from '../../../src/components/LanguageSwitcher.tsx'
import { languageSwitcherOptions } from '../../../src/components/languageSwitcherOptions.ts'

// Non-empty subsets of the supported locales, in every order.
const crewLocalesArb: fc.Arbitrary<Locale[]> = fc.shuffledSubarray<Locale>(['id', 'en'], {
  minLength: 1,
})

// The crew's `default_locale` does not change which options are offered.
const defaultLocaleArb = fc.option(fc.constantFrom<string>('id', 'en', 'fr', ''), { nil: null })

describe("Property 5: Language switcher options match the crew's locales", () => {
  it('languageSwitcherOptions returns exactly the crew locales, in order', () => {
    fc.assert(
      fc.property(crewLocalesArb, (locales) => {
        expect(languageSwitcherOptions(locales)).toEqual(locales)
      }),
      { numRuns: 100 },
    )
  })

  it('LanguageSwitcher renders exactly the crew locales as options, in order', () => {
    fc.assert(
      fc.property(crewLocalesArb, defaultLocaleArb, (locales, defaultLocale) => {
        try {
          const { container } = render(
            <LanguageSwitcher crew={{ locales, default_locale: defaultLocale }} />,
          )
          const select = within(container).getByRole('combobox')
          const options = within(select).getAllByRole('option') as HTMLOptionElement[]
          expect(options.map((option) => option.value)).toEqual(locales)
          expect(options.map((option) => option.lang)).toEqual(locales)
        } finally {
          cleanup()
        }
      }),
      { numRuns: 100 },
    )
  })
})
