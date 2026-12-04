// Feature: web, Property 1: Crew map round-trip. For any object whose keys are
// non-empty strings and whose values are absolute http or https URLs,
// serializing it to JSON and parsing it back with the Crew_Registry produces a
// map equal to the original.
// **Validates: Requirements 1.1, 1.11**

import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { listCrewNames, parseCrewMap } from '../../../src/lib/crew/crewRegistry.ts'

const crewMapArb = fc.dictionary(fc.string({ minLength: 1 }), fc.webUrl())

describe('Property 1: Crew map round-trip', () => {
  it('parseCrewMap(JSON.stringify(map)) equals the original map', () => {
    fc.assert(
      fc.property(crewMapArb, (original) => {
        const parsed = parseCrewMap(JSON.stringify(original))
        expect(parsed).toEqual({ ...original })
        expect(listCrewNames(parsed)).toEqual(Object.keys(original))
      }),
      { numRuns: 200 },
    )
  })
})
