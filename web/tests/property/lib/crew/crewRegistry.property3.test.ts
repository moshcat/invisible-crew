import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { type CrewMap, resolveCrewBaseUrl } from '../../../../src/lib/crew/crewRegistry.ts'

// Feature: web, Property 3: Crew base URL resolution is exact.
// For any crew map and any key present in it, resolving that key returns exactly
// the value stored at that key. For any crew map and any name not present in it,
// resolving that name returns `null`.
// **Validates: Requirements 1.4, 1.5**

// Names that exist on Object.prototype, so a lookup through the prototype chain
// would wrongly "find" them.
const prototypeNames = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']

const crewName = fc.oneof(fc.string({ minLength: 1 }), fc.constantFrom(...prototypeNames))

// Built with Object.fromEntries (as parseCrewMap does) so "__proto__" is an own key.
const crewMap: fc.Arbitrary<CrewMap> = fc
  .uniqueArray(fc.tuple(crewName, fc.webUrl()), { selector: ([name]) => name, maxLength: 10 })
  .map((entries) => Object.fromEntries(entries) as CrewMap)

const lookupName = fc.oneof(fc.string(), fc.constantFrom(...prototypeNames))

describe('Property 3: crew base URL resolution is exact', () => {
  it('returns the stored value for every present key and null for every absent name', () => {
    fc.assert(
      fc.property(crewMap, lookupName, (map, absentCandidate) => {
        for (const [name, url] of Object.entries(map)) {
          expect(resolveCrewBaseUrl(map, name)).toBe(url)
        }
        if (!Object.hasOwn(map, absentCandidate)) {
          expect(resolveCrewBaseUrl(map, absentCandidate)).toBeNull()
        }
      }),
      { numRuns: 200 },
    )
  })
})
