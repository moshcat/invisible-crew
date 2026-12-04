import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../src/lib/api/apiClient.ts'
import {
  LOCALE_STORAGE_KEY,
  applyLocale,
  formatDate,
  formatNumber,
  formatTime,
  getLocale,
  intlLocale,
  parseLanguageTags,
  resolveLocale,
  setLocale,
  t,
  translateApiError,
  translateError,
  translateWith,
  useLocale,
} from '../../../src/i18n/index.ts'

beforeEach(() => {
  applyLocale('id')
})

describe('resolveLocale', () => {
  it('reads Accept-Language-like strings by q weight', () => {
    expect(parseLanguageTags('fr;q=0.5, en-US;q=0.9 , id;q=0')).toEqual(['en-US', 'fr'])
    expect(
      resolveLocale({
        saved: null,
        crewDefault: null,
        browserLanguages: ['fr-FR,id-ID;q=0.4,en;q=0.8'],
        crewLocales: null,
      }),
    ).toBe('en')
  })
})

describe('t()', () => {
  it('returns the message of the active locale and interpolates vars as plain text', () => {
    expect(t('common.retry')).toBe('Coba lagi')
    applyLocale('en')
    expect(t('common.retry')).toBe('Try again')
    expect(translateWith({ id: { k: 'Halo {name}, {name}! {x}' }, en: {} }, 'id', 'k', {
      name: '<b>{x}</b>',
    })).toBe('Halo <b>{x}</b>, <b>{x}</b>! {x}')
  })

  it('falls back to the id catalog and warns in development when a key is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const source = { id: { only_id: 'Hanya id' }, en: {} }
    expect(translateWith(source, 'en', 'only_id')).toBe('Hanya id')
    expect(warn).toHaveBeenCalledOnce()
  })
})

describe('translateError', () => {
  it('translates contract, refusal and client codes', () => {
    expect(translateError('not_found')).toBe('Data yang dicari tidak ditemukan.')
    expect(translateError('opinion_refused')).toMatch(/pendapat/)
    applyLocale('en')
    expect(translateError('network_error')).toMatch(/internet connection/)
  })

  it('shows the generic message for unknown codes and non-API errors', () => {
    const generic = t('errors.generic')
    expect(translateError('some_future_code')).toBe(generic)
    expect(translateError('__proto__')).toBe(generic)
    expect(translateError('generic')).toBe(generic)
    expect(translateApiError(new Error('boom'))).toBe(generic)
    expect(translateApiError(new ApiError('slug_taken', 409))).toBe(t('errors.slug_taken'))
  })
})

describe('setLocale and useLocale', () => {
  it('persists the choice, sets <html lang> and re-renders without a reload', () => {
    const { result } = renderHook(() => useLocale())
    expect(result.current.locale).toBe('id')

    act(() => result.current.setLocale('en'))
    expect(result.current.locale).toBe('en')
    expect(getLocale()).toBe('en')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })

  it('ignores unsupported locales', () => {
    setLocale('fr')
    expect(getLocale()).toBe('id')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull()
  })

  it('re-resolves with the crew config and skips a saved choice the crew does not offer', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'en')
    const { result, rerender } = renderHook(
      ({ crew }: { crew: { default_locale: string; locales: string[] } | null }) => useLocale(crew),
      { initialProps: { crew: { default_locale: 'id', locales: ['id'] } } },
    )
    expect(result.current.locale).toBe('id')

    rerender({ crew: { default_locale: 'id', locales: ['id', 'en'] } })
    expect(result.current.locale).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })
})

describe('Intl helpers', () => {
  it('maps locales to id-ID and en-US', () => {
    expect(intlLocale('id')).toBe('id-ID')
    expect(intlLocale('en')).toBe('en-US')
  })

  it('formats times in the event timezone', () => {
    const value = '2027-01-09T09:00:00+08:00'
    expect(formatTime(value, 'Asia/Makassar', 'id')).toBe('09.00')
    expect(formatTime(value, 'Asia/Makassar', 'en')).toMatch(/^9:00\sAM$/)
    expect(formatTime(value, 'Asia/Jakarta', 'id')).toBe('08.00')
  })

  it('formats a date-only value as that calendar day and numbers with local separators', () => {
    expect(formatDate('2027-01-09', undefined, 'id')).toBe('Sabtu, 9 Januari 2027')
    expect(formatDate('2027-01-09', undefined, 'en')).toBe('Saturday, January 9, 2027')
    expect(formatNumber(1234.5, 'id')).toBe('1.234,5')
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5')
  })

  it('returns unreadable values unchanged instead of throwing', () => {
    expect(formatTime('not a date', 'Asia/Makassar')).toBe('not a date')
    expect(formatTime('2027-01-09T09:00:00+08:00', 'Not/AZone')).toBe('2027-01-09T09:00:00+08:00')
  })
})
