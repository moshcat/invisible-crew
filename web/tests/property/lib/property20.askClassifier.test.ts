// Feature: web, Property 20: Ask responses are classified into exactly one recognized shape
// **Validates: Requirements 7.14**
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { classifyAskResponse } from '../../../src/lib/model/ask.ts'

const text = fc.string()
const locale = fc.constantFrom('id', 'en')

const documentShape = fc.record({
  answer: text,
  source: fc.record({ kind: fc.constant('document'), document: text, section: text, quote: text }),
  locale,
})
const faqShape = fc.record({
  answer: text,
  source: fc.record({ kind: fc.constant('faq'), faq_id: text }),
  locale,
})
const forwardedShape = fc.record({ forwarded: fc.constant(true), question_id: text.filter((s) => s !== '') })
const refusedShape = fc.record({ refused: fc.constantFrom('opinion_refused', 'out_of_scope') })

describe('Property 20: classifyAskResponse yields exactly one recognized shape', () => {
  it('recognizes each exact shape as its own kind', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          documentShape.map((v) => ['document', v] as const),
          faqShape.map((v) => ['faq', v] as const),
          forwardedShape.map((v) => ['forwarded', v] as const),
          refusedShape.map((v) => ['refused', v] as const),
        ),
        ([kind, value]) => {
          expect(classifyAskResponse(value).kind).toBe(kind)
        },
      ),
      { numRuns: 200 },
    )
  })

  it('classifies a valid shape with an extra field, a missing field or a wrong type as unrecognized', () => {
    const valid = fc.oneof(documentShape, faqShape, forwardedShape, refusedShape)
    const mutated = fc
      .tuple(valid, fc.constantFrom('extra', 'missing', 'wrongType'), fc.jsonValue())
      .map(([base, how, junk]) => {
        const copy: Record<string, unknown> = { ...base }
        const keys = Object.keys(copy)
        if (how === 'extra') copy.zz_extra = junk
        else if (how === 'missing') delete copy[keys[0]]
        else copy[keys[0]] = { wrong: junk }
        return copy
      })
    fc.assert(
      fc.property(mutated, (value) => {
        expect(classifyAskResponse(value).kind).toBe('unrecognized')
      }),
      { numRuns: 200 },
    )
  })

  it('classifies arbitrary JSON values, and non-JSON values, without throwing and as unrecognized unless an exact shape', () => {
    fc.assert(
      fc.property(fc.oneof(fc.jsonValue(), fc.anything()), (value) => {
        const outcome = classifyAskResponse(value)
        const kinds = ['document', 'faq', 'forwarded', 'refused', 'unrecognized']
        expect(kinds).toContain(outcome.kind)
      }),
      { numRuns: 200 },
    )
    for (const v of [null, undefined, 1, 'x', [], [{ refused: 'out_of_scope' }]]) {
      expect(classifyAskResponse(v).kind).toBe('unrecognized')
    }
    expect(classifyAskResponse({ refused: 'something_else' }).kind).toBe('unrecognized')
    expect(classifyAskResponse({ forwarded: false, question_id: 'q' }).kind).toBe('unrecognized')
  })
})
