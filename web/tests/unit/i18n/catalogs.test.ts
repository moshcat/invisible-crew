import { describe, expect, it } from 'vitest'
import apiDoc from '../../../../docs/api.md?raw'
import enCatalog from '../../../src/i18n/en.json'
import idCatalog from '../../../src/i18n/id.json'
import { resolveLocale } from '../../../src/i18n/index.ts'
import type { ResolveLocaleInput } from '../../../src/i18n/index.ts'

const catalogs: Record<'id' | 'en', Record<string, unknown>> = { id: idCatalog, en: enCatalog }

/**
 * Reads the codes from the table under `heading` in `docs/api.md`, so a code
 * added to the Contract fails this test until both catalogs translate it.
 */
function codesFromTable(markdown: string, heading: string): string[] {
  const lines = markdown.split(/\r?\n/)
  const start = lines.findIndex((line) => line.trim() === heading)
  if (start === -1) return []
  const codes: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break
    const match = /^\|\s*`([a-z0-9_]+)`\s*\|/.exec(line)
    if (match) codes.push(match[1])
  }
  return codes
}

const errorCodes = codesFromTable(apiDoc, '### Error codes')
const refusalCodes = codesFromTable(apiDoc, '### Refusal codes')

function missingIn(catalog: Record<string, unknown>, codes: readonly string[]): string[] {
  return codes.filter((code) => {
    const message = catalog[`errors.${code}`]
    return typeof message !== 'string' || message.trim() === ''
  })
}

describe('message catalogs', () => {
  it('id.json and en.json have identical keys', () => {
    const idKeys = Object.keys(idCatalog).sort()
    const enKeys = Object.keys(enCatalog).sort()
    expect(enKeys.filter((key) => !idKeys.includes(key))).toEqual([])
    expect(idKeys.filter((key) => !enKeys.includes(key))).toEqual([])
    expect(enKeys).toEqual(idKeys)
  })

  it('reads the error and refusal tables from docs/api.md', () => {
    // Guards the parser: an empty list would make the next test pass vacuously.
    expect(errorCodes).toEqual(expect.arrayContaining(['validation_failed', 'not_found', 'internal_error']))
    expect(errorCodes.length).toBeGreaterThanOrEqual(20)
    expect(new Set(errorCodes).size).toBe(errorCodes.length)
    expect(refusalCodes).toEqual(expect.arrayContaining(['opinion_refused', 'out_of_scope']))
  })

  it.each(['id', 'en'] as const)('the %s catalog has a message for every contract error code', (locale) => {
    expect(missingIn(catalogs[locale], errorCodes)).toEqual([])
  })

  it.each(['id', 'en'] as const)(
    'the %s catalog has a message for every refusal code, network_error and the generic fallback',
    (locale) => {
      expect(missingIn(catalogs[locale], [...refusalCodes, 'network_error', 'generic'])).toEqual([])
    },
  )
})

describe('Locale_Resolver fallback order', () => {
  const base: ResolveLocaleInput = {
    saved: null,
    crewDefault: null,
    browserLanguages: [],
    crewLocales: ['id', 'en'],
  }

  it('prefers the saved choice over default_locale and the browser language', () => {
    expect(resolveLocale({ ...base, saved: 'en', crewDefault: 'id', browserLanguages: ['id-ID'] })).toBe('en')
    expect(resolveLocale({ ...base, saved: 'id', crewDefault: 'en', browserLanguages: ['en-US'] })).toBe('id')
  })

  it('uses default_locale when nothing is saved', () => {
    expect(resolveLocale({ ...base, crewDefault: 'en', browserLanguages: ['id-ID'] })).toBe('en')
  })

  it('uses the browser language when there is no saved choice or default_locale', () => {
    expect(resolveLocale({ ...base, browserLanguages: ['en-GB'] })).toBe('en')
    expect(resolveLocale({ ...base, crewLocales: null, browserLanguages: ['fr-FR', 'en-US'] })).toBe('en')
  })

  it('falls back to id when no source gives a supported locale', () => {
    expect(resolveLocale(base)).toBe('id')
    expect(resolveLocale({ ...base, crewLocales: null, browserLanguages: ['fr-FR', 'de'] })).toBe('id')
  })

  it('skips values that are not id or en', () => {
    expect(resolveLocale({ ...base, saved: 'fr', crewDefault: 'en' })).toBe('en')
    expect(resolveLocale({ ...base, saved: 'fr', crewDefault: 'de', browserLanguages: ['en-US'] })).toBe('en')
    expect(resolveLocale({ ...base, saved: 'EN-us', crewDefault: 'xx', browserLanguages: ['ja'] })).toBe('id')
  })

  it("skips a saved choice, default_locale or browser language missing from the crew's locales", () => {
    const enOnly = { ...base, crewLocales: ['en'] }
    expect(resolveLocale({ ...enOnly, saved: 'id', crewDefault: 'en' })).toBe('en')
    expect(resolveLocale({ ...enOnly, crewDefault: 'id', browserLanguages: ['id-ID', 'en-US'] })).toBe('en')

    const idOnly = { ...base, crewLocales: ['id'] }
    expect(resolveLocale({ ...idOnly, saved: 'en', crewDefault: 'en', browserLanguages: ['en-US'] })).toBe('id')
    expect(resolveLocale({ ...idOnly, saved: 'en', crewDefault: 'id' })).toBe('id')
  })
})
