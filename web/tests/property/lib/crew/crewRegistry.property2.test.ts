// Feature: web, Property 2: Malformed crew configuration is always rejected.
// For any string that is missing, is not valid JSON, parses to a non-object
// (array, number, string, null), or parses to an object containing at least one
// value that is not an absolute http/https URL, parsing it with the
// Crew_Registry throws a configuration error and never returns a map.
//
// **Validates: Requirements 1.2**

import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { CrewConfigError, type CrewConfigErrorReason, parseCrewMap } from '../../../../src/lib/crew/crewRegistry.ts'

type Case = { raw: string | undefined; reason: CrewConfigErrorReason }

/** `VITE_CREWS` unset, empty, or whitespace only. */
const missing: fc.Arbitrary<Case> = fc
  .oneof(
    fc.constant(undefined),
    fc.string({ unit: fc.constantFrom(' ', '\t', '\n', '\r', '\u00a0', '\ufeff') }),
  )
  .map((raw) => ({ raw, reason: 'missing' as const }))

function isInvalidJson(s: string): boolean {
  try {
    JSON.parse(s)
    return false
  } catch {
    return true
  }
}

/** A non-blank string that `JSON.parse` rejects. */
const invalidJson: fc.Arbitrary<Case> = fc
  .string({ minLength: 1 })
  .filter((s) => s.trim() !== '' && isInvalidJson(s))
  .map((raw) => ({ raw, reason: 'invalid_json' as const }))

/** Valid JSON whose top-level value is an array, number, string, boolean or null. */
const notObject: fc.Arbitrary<Case> = fc
  .oneof(
    fc.array(fc.jsonValue(), { maxLength: 5 }),
    fc.integer(),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.string(),
    fc.boolean(),
    fc.constant(null),
  )
  .map((value) => ({ raw: JSON.stringify(value), reason: 'not_object' as const }))

/**
 * Values that are never an absolute http(s) URL, built without relying on the
 * implementation's own URL check.
 */
const badUrlValue: fc.Arbitrary<unknown> = fc.oneof(
  // Non-string JSON values.
  fc.integer(),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.jsonValue(), { maxLength: 3 }),
  fc.dictionary(fc.string(), fc.jsonValue(), { maxKeys: 3 }),
  // Empty, relative, or other-scheme strings.
  fc.constant(''),
  fc.string().map((s) => `/${s}`),
  fc
    .tuple(fc.constantFrom('ftp', 'mailto', 'file', 'ws', 'wss', 'data', 'javascript'), fc.string())
    .map(([scheme, rest]) => `${scheme}:${rest}`),
  // A valid URL padded with whitespace is not itself an absolute URL value.
  fc
    .tuple(fc.constantFrom(' ', '\t', '\n'), fc.webUrl(), fc.boolean())
    .map(([pad, url, before]) => (before ? `${pad}${url}` : `${url}${pad}`)),
  // Any string that cannot carry an http(s) scheme, even after the URL parser
  // drops tab/newline characters.
  fc.string().filter((s) => !/https?/i.test(s.replace(/[\t\n\r]/g, ''))),
)

/** A JSON object with unique keys where at least one value is a bad URL. */
const invalidUrl: fc.Arbitrary<Case> = fc
  .uniqueArray(fc.string(), { minLength: 1, maxLength: 6 })
  .chain((keys) =>
    fc.tuple(
      fc.constant(keys),
      fc.array(fc.oneof(fc.webUrl(), badUrlValue), {
        minLength: keys.length,
        maxLength: keys.length,
      }),
      fc.nat({ max: keys.length - 1 }),
      badUrlValue,
    ),
  )
  .map(([keys, values, badIndex, bad]) => {
    const entries = keys.map((key, i): [string, unknown] => [key, i === badIndex ? bad : values[i]])
    return { raw: JSON.stringify(Object.fromEntries(entries)), reason: 'invalid_url' as const }
  })

describe('Property 2: malformed crew configuration is always rejected', () => {
  it('throws CrewConfigError and never returns a map', () => {
    fc.assert(
      fc.property(fc.oneof(missing, invalidJson, notObject, invalidUrl), ({ raw, reason }) => {
        let result: unknown
        let error: unknown
        try {
          result = parseCrewMap(raw)
        } catch (err) {
          error = err
        }
        expect(result).toBeUndefined()
        expect(error).toBeInstanceOf(CrewConfigError)
        expect((error as CrewConfigError).reason).toBe(reason)
      }),
      { numRuns: 300 },
    )
  })
})
