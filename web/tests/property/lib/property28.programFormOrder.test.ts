// @vitest-environment node
// Feature: web, Property 28: Uploaded files become multipart parts in the same order
// **Validates: Requirements 13.4**
//
// Node environment: File and FormData are Node's own, so the parts can be read back.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { buildProgramForm } from '../../../src/lib/validation/programUpload.ts'

const fileArb = fc
  .record({
    name: fc.stringMatching(/^[a-z0-9]{1,8}\.(md|txt|pdf|png)$/),
    content: fc.string({ maxLength: 20 }),
  })
  .map(({ name, content }) => new File([content], name, { type: 'text/plain' }))

describe('Property 28: multipart parts keep the selected order', () => {
  it('has exactly one file part per selected file, in selection order', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fileArb, { minLength: 1, maxLength: 5 }), async (files) => {
        const form = buildProgramForm({ slug: 'pemira-2026', files })
        const parts = form.getAll('file') as File[]
        expect(parts).toHaveLength(files.length)
        expect(parts.map((p) => p.name)).toEqual(files.map((f) => f.name))
        const texts = await Promise.all(parts.map((p) => p.text()))
        expect(texts).toEqual(await Promise.all(files.map((f) => f.text())))
        // No other part is a file.
        const fileEntries = [...form.entries()].filter(([, v]) => typeof v !== 'string')
        expect(fileEntries).toHaveLength(files.length)
      }),
      { numRuns: 100 },
    )
  })
})
