// Feature: web, Property 4: Locale resolution is total and follows the fallback
// order. For any combination of a saved-choice value, a crew `default_locale`
// value, a list of browser language tags, and a crew `locales` list (each
// arbitrary, including null/empty/unsupported/malformed values), `resolveLocale`
// always returns 'id' or 'en', never throws, and returns the first of (saved
// choice, `default_locale`, first supported browser language, 'id') that is
// itself 'id' or 'en' and, when the crew's `locales` is known, is a member of it.
// **Validates: Requirements 2.3, 2.4, 2.13**

import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { resolveLocale, type Locale, type ResolveLocaleInput } from '../../../src/i18n/index.ts'

type Supported = Locale | null

// Saved choice and `default_locale` must be exactly 'id' or 'en' to count.
const exactValueArb: fc.Arbitrary<string | null> = fc.oneof(
  fc.constantFrom<string | null>('id', 'en', null, '', 'ID', 'En', ' en', 'en-US', 'fr', 'null'),
  fc.string(),
)

// Browser tags paired with the locale they map to (by primary subtag, case-insensitive).
const browserTagArb: fc.Arbitrary<[string, Supported]> = fc.constantFrom<[string, Supported]>(
  ['id', 'id'],
  ['ID', 'id'],
  ['id-ID', 'id'],
  ['id_ID', 'id'],
  ['en', 'en'],
  ['EN', 'en'],
  ['en-US', 'en'],
  ['en-GB', 'en'],
  ['en_AU', 'en'],
  ['fr', null],
  ['fr-FR', null],
  ['de-DE', null],
  ['ms-MY', null],
  ['english', null],
  ['ind', null],
  ['', null],
  ['*', null],
)

const crewLocalesArb: fc.Arbitrary<string[] | null> = fc.option(
  fc.array(fc.constantFrom('id', 'en', 'fr', '', 'EN', 'id-ID'), { maxLength: 5 }),
  { nil: null },
)

function asExact(value: string | null): Supported {
  return value === 'id' || value === 'en' ? value : null
}

/** Reference model of the fallback chain in Requirements 2.3 and 2.4. */
function expectedLocale(
  saved: string | null,
  crewDefault: string | null,
  browser: readonly Supported[],
  crewLocales: readonly string[] | null,
): Locale {
  const allowed = (candidate: Supported): candidate is Locale =>
    candidate !== null && (crewLocales === null || crewLocales.includes(candidate))
  const candidates: Supported[] = [asExact(saved), asExact(crewDefault), ...browser]
  return candidates.find(allowed) ?? 'id'
}

// Malformed input for the totality check: wrong types, Accept-Language-like strings and junk.
const acceptLanguageArb = fc
  .array(
    fc.tuple(
      fc.oneof(fc.constantFrom('id', 'en', 'en-US', 'id-ID', 'fr', '*', ''), fc.string()),
      fc.option(fc.oneof(fc.double(), fc.constantFrom('0', '1', 'abc', '')), { nil: undefined }),
    ),
    { maxLength: 6 },
  )
  .map((parts) =>
    parts.map(([tag, q]) => (q === undefined ? tag : `${tag};q=${String(q)}`)).join(','),
  )

const anyValueArb = fc.oneof(fc.anything(), fc.string(), acceptLanguageArb)

const malformedInputArb = fc.oneof(
  fc.record({
    saved: anyValueArb,
    crewDefault: anyValueArb,
    browserLanguages: fc.oneof(fc.array(anyValueArb, { maxLength: 6 }), anyValueArb),
    crewLocales: fc.oneof(fc.array(anyValueArb, { maxLength: 6 }), anyValueArb),
  }),
  fc.anything(),
)

describe('Property 4: Locale resolution is total and follows the fallback order', () => {
  it('returns the first allowed of saved, default_locale, browser language, then id', () => {
    fc.assert(
      fc.property(
        exactValueArb,
        exactValueArb,
        fc.array(browserTagArb, { maxLength: 6 }),
        crewLocalesArb,
        (saved, crewDefault, browserTags, crewLocales) => {
          const input: ResolveLocaleInput = {
            saved,
            crewDefault,
            browserLanguages: browserTags.map(([tag]) => tag),
            crewLocales,
          }
          const expected = expectedLocale(
            saved,
            crewDefault,
            browserTags.map(([, locale]) => locale),
            crewLocales,
          )
          expect(resolveLocale(input)).toBe(expected)
        },
      ),
      { numRuns: 300 },
    )
  })

  it("always returns 'id' or 'en' and never throws for malformed input", () => {
    fc.assert(
      fc.property(malformedInputArb, (input) => {
        let result: unknown
        expect(() => {
          result = resolveLocale(input as ResolveLocaleInput)
        }).not.toThrow()
        expect(['id', 'en']).toContain(result)
      }),
      { numRuns: 300 },
    )
  })
})
