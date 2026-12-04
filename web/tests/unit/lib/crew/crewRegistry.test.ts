import { describe, expect, it } from 'vitest'
import {
  CrewConfigError,
  listCrewNames,
  parseCrewMap,
  resolveCrewBaseUrl,
} from '../../../../src/lib/crew/crewRegistry.ts'

const valid = JSON.stringify({
  study: 'http://localhost:8001',
  pemira: 'https://pemira.example.com/api',
})

function reasonOf(raw: string | undefined): string | undefined {
  try {
    parseCrewMap(raw)
  } catch (err) {
    expect(err).toBeInstanceOf(CrewConfigError)
    return (err as CrewConfigError).reason
  }
  return undefined
}

describe('parseCrewMap', () => {
  it('parses a valid map and keeps values unchanged', () => {
    expect(parseCrewMap(valid)).toEqual({
      study: 'http://localhost:8001',
      pemira: 'https://pemira.example.com/api',
    })
  })

  it('accepts an empty object', () => {
    expect(parseCrewMap('{}')).toEqual({})
  })

  it('rejects a missing or blank value', () => {
    expect(reasonOf(undefined)).toBe('missing')
    expect(reasonOf('')).toBe('missing')
    expect(reasonOf('   ')).toBe('missing')
  })

  it('rejects invalid JSON', () => {
    expect(reasonOf('{study: http://x}')).toBe('invalid_json')
  })

  it('rejects JSON that is not an object', () => {
    for (const raw of ['[]', '["http://a"]', '1', '"http://a"', 'null', 'true']) {
      expect(reasonOf(raw)).toBe('not_object')
    }
  })

  it('rejects values that are not absolute http(s) URLs', () => {
    for (const value of ['/api', 'localhost:8001', 'ftp://a.example', 'mailto:a@b.c', '', 1, null, {}]) {
      expect(reasonOf(JSON.stringify({ study: value }))).toBe('invalid_url')
    }
  })

  it('treats "__proto__" as a normal key', () => {
    const map = parseCrewMap('{"__proto__": "http://a.example"}')
    expect(Object.getPrototypeOf(map)).toBe(Object.prototype)
    expect(listCrewNames(map)).toEqual(['__proto__'])
    expect(resolveCrewBaseUrl(map, '__proto__')).toBe('http://a.example')
  })
})

describe('resolveCrewBaseUrl', () => {
  const map = parseCrewMap(valid)

  it('returns the base URL for a known crew', () => {
    expect(resolveCrewBaseUrl(map, 'study')).toBe('http://localhost:8001')
  })

  it('returns null for an unknown crew, including inherited property names', () => {
    expect(resolveCrewBaseUrl(map, 'nope')).toBeNull()
    expect(resolveCrewBaseUrl(map, 'toString')).toBeNull()
    expect(resolveCrewBaseUrl(map, 'constructor')).toBeNull()
  })
})

describe('listCrewNames', () => {
  it('lists every crew in insertion order', () => {
    expect(listCrewNames(parseCrewMap(valid))).toEqual(['study', 'pemira'])
  })
})
