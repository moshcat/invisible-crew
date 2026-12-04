import { describe, expect, it } from 'vitest'
import { contractEndpoints, contractExample, shapeMismatches } from '../support/contractDoc.ts'

// The Mock_Layer parity tests are only as strict as this comparison, so it is tested on its own.
describe('shapeMismatches', () => {
  const example = { id: 'a', n: 1, tags: ['x'], items: [{ a: 1 }, { a: 2, b: null }], next: null }

  it('accepts the same structure with other values and nulls', () => {
    expect(shapeMismatches({ id: 'b', n: 2, tags: [], items: [{ a: 3, b: 'x' }], next: '2027-01-09' }, example)).toEqual([])
    expect(shapeMismatches({ id: null, n: 0, tags: ['y'], items: [{ a: 1, b: null }], next: null }, example)).toEqual([])
  })

  it('reports extra keys, missing keys and type changes, including inside array items', () => {
    expect(shapeMismatches({ id: 'a', n: '1', tags: [1], items: [{ a: 1, b: 2, c: 3 }], extra: true }, example)).toEqual([
      'next: missing',
      'n: expected number, got "1"',
      'tags[0]: expected string, got 1',
      'items[0].c: not in the contract example',
      'extra: not in the contract example',
    ])
  })

  it('skips ignored free-form paths', () => {
    const crew = { plugins: [{ id: 'roster', config: { role: 'mentor' } }] }
    expect(shapeMismatches({ plugins: [{ id: 'phases', config: { other: 1 } }] }, crew, ['plugins[].config'])).toEqual([])
  })
})

describe('docs/api.md reader', () => {
  it('finds examples by heading and label, and fails loudly when an example is missing', () => {
    expect(contractExample('GET /crew', '**Response `200`**')).toMatchObject({ kind: 'series' })
    expect(() => contractExample('GET /crew', '**Request**')).toThrow(/found 0/)
  })

  it('reads the endpoint index with its auth column', () => {
    expect(contractEndpoints()).toContainEqual({ method: 'POST', path: '/events/{slug}/delay', auth: 'Organizer', kind: 'any' })
  })
})
