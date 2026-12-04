// Feature: web, Property 11: Stripping `t` from a query string preserves every other parameter
// **Validates: Requirements 9.2, 9.10**
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { stripTokenParam } from '../../../src/lib/auth/tokenStore.ts'

// ASCII strings hit `&`, `=`, `%`, `t` often; full-Unicode strings cover multi-byte encoding.
const anyText = fc.oneof(fc.string(), fc.string({ unit: 'binary' }))

// A non-token parameter, already encoded into its `key=value` segment.
const otherParam = fc
  .tuple(
    anyText.filter((key) => key !== 't'),
    anyText,
  )
  .map(([key, value]) => ({
    key,
    value,
    segment: `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
  }))

// The forms a `t` parameter can take in a real URL: plain, value-less, and percent-encoded key.
const tokenSegment = fc.oneof(
  anyText.map((value) => `t=${encodeURIComponent(value)}`),
  fc.constant('t'),
  anyText.map((value) => `%74=${encodeURIComponent(value)}`),
)

// Interleaves zero or more `t` segments at arbitrary positions among the other parameters.
const queryCase = fc
  .record({
    others: fc.array(otherParam, { maxLength: 10 }),
    tokens: fc.array(fc.tuple(tokenSegment, fc.nat()), { maxLength: 4 }),
    leadingQuestionMark: fc.boolean(),
  })
  .map(({ others, tokens, leadingQuestionMark }) => {
    const segments = others.map((p) => p.segment)
    for (const [segment, pos] of tokens) {
      segments.splice(pos % (segments.length + 1), 0, segment)
    }
    return {
      others,
      search: (leadingQuestionMark ? '?' : '') + segments.join('&'),
      leadingQuestionMark,
    }
  })

describe('Property 11: stripTokenParam', () => {
  it('removes every t parameter and keeps every other parameter unchanged and in order', () => {
    fc.assert(
      fc.property(queryCase, ({ others, search, leadingQuestionMark }) => {
        const result = stripTokenParam(search)

        // Every other parameter survives byte-for-byte, in the same relative order.
        const expected =
          others.length === 0
            ? ''
            : (leadingQuestionMark ? '?' : '') + others.map((p) => p.segment).join('&')
        expect(result).toBe(expected)

        // Read back the way the app reads the token: no `t`, and the other keys/values intact.
        const parsed = new URLSearchParams(result)
        expect(parsed.has('t')).toBe(false)
        expect([...parsed.entries()]).toEqual(others.map((p) => [p.key, p.value]))
      }),
      { numRuns: 200 },
    )
  })
})
