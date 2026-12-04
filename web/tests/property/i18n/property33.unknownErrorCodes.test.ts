// Feature: web, Property 33: Unknown error codes never surface as the only visible text
//
// For any error code string that is not a key in either message catalog, the
// Web_App shows the generic translated error message, and the raw code string
// is never the sole text shown to the user.
//
// **Validates: Requirements 21.3**

import fc from 'fast-check'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../src/lib/api/apiClient.ts'
import enCatalog from '../../../src/i18n/en.json'
import idCatalog from '../../../src/i18n/id.json'
import {
  SUPPORTED_LOCALES,
  applyLocale,
  errorMessageKey,
  translateApiError,
  translateError,
} from '../../../src/i18n/index.ts'

const NUM_RUNS = 200

const genericMessages = new Set([idCatalog['errors.generic'], enCatalog['errors.generic']])

function isKnownCode(code: string): boolean {
  const key = `errors.${code}`
  return Object.hasOwn(idCatalog, key) || Object.hasOwn(enCatalog, key)
}

// Codes shaped like real contract codes (`snake_case`), names that collide with
// `Object.prototype` members, and arbitrary Unicode strings, including empty ones.
const codeLike = fc.stringMatching(/^[a-z][a-z0-9_]{0,30}$/)
const prototypeNames = fc.constantFrom(
  '__proto__',
  'constructor',
  'toString',
  'hasOwnProperty',
  'valueOf',
  'prototype',
)
const anyString = fc.string({ unit: 'grapheme', maxLength: 40 })

const unknownCode = fc
  .oneof(codeLike, prototypeNames, anyString)
  // A string equal to a generic message cannot be told apart from it on screen.
  .filter((code) => !isKnownCode(code) && !genericMessages.has(code))

const locale = fc.constantFrom(...SUPPORTED_LOCALES)
const status = fc.option(fc.integer({ min: 400, max: 599 }), { nil: null })

// `t()` warns in development for missing keys; unknown codes must not reach it.
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

beforeEach(() => {
  applyLocale('id')
  warn.mockClear()
})

afterAll(() => {
  warn.mockRestore()
  applyLocale('id')
})

function assertGeneric(shown: string, code: string, active: 'id' | 'en'): void {
  const expected = active === 'id' ? idCatalog['errors.generic'] : enCatalog['errors.generic']
  expect(shown).toBe(expected)
  expect(shown.trim()).not.toBe('')
  expect(shown).not.toBe(code)
  if (code.trim() !== '') expect(shown.trim()).not.toBe(code.trim())
}

describe('Property 33: unknown error codes never surface as the only visible text', () => {
  it('translateError returns the generic message of the active locale', () => {
    fc.assert(
      fc.property(unknownCode, locale, (code, active) => {
        applyLocale(active)
        expect(errorMessageKey(code)).toBeNull()
        assertGeneric(translateError(code), code, active)
        expect(warn).not.toHaveBeenCalled()
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('translateApiError returns the generic message for an ApiError with an unknown code', () => {
    fc.assert(
      fc.property(unknownCode, status, locale, (code, httpStatus, active) => {
        applyLocale(active)
        assertGeneric(translateApiError(new ApiError(code, httpStatus)), code, active)
      }),
      { numRuns: NUM_RUNS },
    )
  })
})
