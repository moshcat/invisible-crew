// Feature: web, Property 27: Program upload file selection validation matches the Contract's limits
// **Validates: Requirements 13.2, 13.3**
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { validateProgramFiles, type ProgramFileLike } from '../../../src/lib/validation/programUpload.ts'

const MB = 1024 * 1024
const ACCEPTED = ['image/jpeg', 'image/png', 'application/pdf', 'text/plain', 'text/markdown']
const OTHER = ['image/gif', 'application/zip', 'text/html', 'video/mp4', 'application/json']

// Names have no extension, so the declared MIME type alone decides acceptance.
const typeArb = fc.oneof(fc.constantFrom(...ACCEPTED), fc.constantFrom(...ACCEPTED), fc.constantFrom(...OTHER))
const sizeArb = fc.oneof(
  fc.integer({ min: 0, max: 12 * MB }),
  fc.constantFrom(0, 10 * MB, 10 * MB + 1, 5 * MB, 25 * MB),
)
const selectionArb = fc.array(
  fc.record({ name: fc.stringMatching(/^[a-z]{1,8}$/), type: typeArb, size: sizeArb }),
  { minLength: 0, maxLength: 7 },
)

function oracle(files: readonly ProgramFileLike[]): boolean {
  return (
    files.length >= 1 &&
    files.length <= 5 &&
    files.every((f) => ACCEPTED.includes(f.type)) &&
    files.every((f) => f.size <= 10 * MB) &&
    files.reduce((sum, f) => sum + f.size, 0) <= 25 * MB
  )
}

describe('Property 27: program file selection validation', () => {
  it('accepts a selection iff count, types, per-file size and total size are within the limits', () => {
    fc.assert(
      fc.property(selectionArb, (files) => {
        expect(validateProgramFiles(files).ok).toBe(oracle(files))
      }),
      { numRuns: 300 },
    )
  })

  it('accepts large total just under the limit and rejects just over it', () => {
    const f = (size: number): ProgramFileLike => ({ name: 'a', type: 'application/pdf', size })
    expect(validateProgramFiles([f(10 * MB), f(10 * MB), f(5 * MB)]).ok).toBe(true)
    expect(validateProgramFiles([f(10 * MB), f(10 * MB), f(5 * MB + 1)]).ok).toBe(false)
  })
})
