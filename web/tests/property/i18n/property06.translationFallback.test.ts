// Feature: web, Property 6: Missing translation keys fall back to the `id`
// catalog. For any message key that exists in the `id` catalog, if the active
// locale's catalog lacks that key, `t()` returns the `id` catalog's value for
// that key.
// **Validates: Requirements 2.11**

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { catalogs, translateWith, type MessageVars } from '../../../src/i18n/index.ts'

type Source = Parameters<typeof translateWith>[0]

/** Copy of `catalog` without the keys in `missing`. Keys are own properties, even `__proto__`. */
function without(
  catalog: Readonly<Record<string, string>>,
  missing: ReadonlySet<string>,
): Record<string, string> {
  return Object.fromEntries(Object.entries(catalog).filter(([key]) => !missing.has(key)))
}

const keyArb = fc.string({ minLength: 1, maxLength: 20 })
const placeholderNameArb = fc.constantFrom('name', 'count', 'x', 'time')

// Messages mix free text with `{name}` placeholders so interpolation is exercised too.
const messageArb = fc
  .array(fc.oneof(fc.string({ maxLength: 10 }), placeholderNameArb.map((n) => `{${n}}`)), {
    maxLength: 6,
  })
  .map((parts) => parts.join(''))

const varsArb: fc.Arbitrary<MessageVars | undefined> = fc.option(
  fc.dictionary(placeholderNameArb, fc.oneof(fc.string({ maxLength: 10 }), fc.integer())),
  { nil: undefined },
)

// An `id` catalog with at least one key, plus the subset of its keys the `en` catalog lacks.
const syntheticArb = fc
  .dictionary(keyArb, messageArb, { minKeys: 1, maxKeys: 15 })
  .chain((id) => {
    const keys = Object.keys(id)
    return fc.record({
      id: fc.constant(id),
      missing: fc.subarray(keys, { minLength: 1 }),
      // `en` keeps its own (different) messages for the keys it still has.
      enPrefix: fc.constantFrom('EN:', 'en-', '[en] '),
      vars: varsArb,
    })
  })

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
})

describe('Property 6: Missing translation keys fall back to the id catalog', () => {
  it('returns the id message for every key the active catalog lacks (synthetic catalogs)', () => {
    fc.assert(
      fc.property(syntheticArb, ({ id, missing, enPrefix, vars }) => {
        const missingSet = new Set(missing)
        const en = Object.fromEntries(
          Object.entries(without(id, missingSet)).map(([key, value]) => [key, enPrefix + value]),
        )
        const source: Source = { id, en }

        for (const key of missing) {
          warn.mockClear()
          const expected = translateWith(source, 'id', key, vars)
          expect(translateWith(source, 'en', key, vars)).toBe(expected)
          if (vars === undefined) expect(translateWith(source, 'en', key)).toBe(id[key])
          // The fallback is reported in development (Requirement 2.11).
          expect(warn).toHaveBeenCalled()
          expect(String(warn.mock.calls[0][0])).toContain(key)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('returns the real id.json message when en.json lacks that key', () => {
    const idKeys = Object.keys(catalogs.id)
    fc.assert(
      fc.property(fc.subarray(idKeys, { minLength: 1, maxLength: 10 }), (missing) => {
        const source: Source = { id: catalogs.id, en: without(catalogs.en, new Set(missing)) }
        for (const key of missing) {
          expect(translateWith(source, 'en', key)).toBe(catalogs.id[key])
        }
      }),
      { numRuns: 100 },
    )
  })
})
