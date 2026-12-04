// Feature: web, Property 21: Forwarded and tracked question ids round-trip through storage
// **Validates: Requirements 7.5, 7.6, 7.7, 7.8, 7.9, 7.15**
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  addQuestionId,
  loadQuestionIds,
  questionsStorageKey,
  removeQuestionId,
  saveQuestionIds,
  type QuestionStorage,
} from '../../../src/lib/model/ask.ts'

function memoryStorage(): QuestionStorage {
  const map = new Map<string, string>()
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  }
}

const name = fc.string({ minLength: 1, maxLength: 12 })
const uniqueIds = fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 10 })

describe('Property 21: question ids round-trip through storage', () => {
  it('save then load returns an equal list', () => {
    fc.assert(
      fc.property(name, name, fc.array(fc.string()), (crew, slug, ids) => {
        const storage = memoryStorage()
        saveQuestionIds(crew, slug, ids, storage)
        expect(loadQuestionIds(crew, slug, storage)).toEqual(ids)
      }),
      { numRuns: 200 },
    )
  })

  it('a forwarded id is in the stored list afterward, once, and earlier ids stay', () => {
    fc.assert(
      fc.property(name, name, uniqueIds, fc.string({ minLength: 1 }), (crew, slug, ids, id) => {
        const storage = memoryStorage()
        saveQuestionIds(crew, slug, ids, storage)
        addQuestionId(crew, slug, id, storage)
        addQuestionId(crew, slug, id, storage)
        const stored = loadQuestionIds(crew, slug, storage)
        expect(stored.filter((s) => s === id)).toHaveLength(1)
        for (const old of ids) expect(stored).toContain(old)
      }),
      { numRuns: 200 },
    )
  })

  it('removing an id (not_found) drops it and keeps every other id in order', () => {
    fc.assert(
      fc.property(name, name, uniqueIds, fc.nat(), (crew, slug, ids, pick) => {
        fc.pre(ids.length > 0)
        const gone = ids[pick % ids.length]
        const storage = memoryStorage()
        saveQuestionIds(crew, slug, ids, storage)
        removeQuestionId(crew, slug, gone, storage)
        expect(loadQuestionIds(crew, slug, storage)).toEqual(ids.filter((s) => s !== gone))
      }),
      { numRuns: 200 },
    )
  })

  it('lists of different events do not mix', () => {
    fc.assert(
      fc.property(name, name, name, uniqueIds, (crew, slugA, slugB, ids) => {
        fc.pre(slugA !== slugB)
        const storage = memoryStorage()
        saveQuestionIds(crew, slugA, ids, storage)
        expect(loadQuestionIds(crew, slugB, storage)).toEqual([])
        expect(questionsStorageKey(crew, slugA)).not.toBe(questionsStorageKey(crew, slugB))
      }),
      { numRuns: 100 },
    )
  })
})
