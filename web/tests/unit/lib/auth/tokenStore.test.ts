import { describe, expect, it } from 'vitest'
import { clearToken, getToken, saveToken, stripTokenParam } from '../../../../src/lib/auth/tokenStore.ts'

describe('Token_Store storage', () => {
  it('saves, reads and clears a token scoped by crew in sessionStorage', () => {
    saveToken('campus-election', 'tok-a')
    saveToken('study', 'tok-b')

    expect(getToken('campus-election')).toBe('tok-a')
    expect(getToken('study')).toBe('tok-b')
    expect(sessionStorage.getItem('organizer_token:campus-election')).toBe('tok-a')
    expect(localStorage.length).toBe(0)

    clearToken('campus-election')
    expect(getToken('campus-election')).toBeNull()
    expect(getToken('study')).toBe('tok-b')
  })

  it('returns null when no token is saved', () => {
    expect(getToken('unknown')).toBeNull()
  })
})

describe('stripTokenParam', () => {
  it('removes t and keeps other parameters in order', () => {
    expect(stripTokenParam('?a=1&t=secret&b=x%20y')).toBe('?a=1&b=x%20y')
  })

  it('removes every occurrence of t, including an encoded key', () => {
    expect(stripTokenParam('?t=1&a=2&t=3&%74=4')).toBe('?a=2')
  })

  it('returns an empty string when only t was present', () => {
    expect(stripTokenParam('?t=secret')).toBe('')
    expect(stripTokenParam('')).toBe('')
    expect(stripTokenParam('?')).toBe('')
  })

  it('does not strip keys that merely start with t', () => {
    expect(stripTokenParam('tab=1&t=2&tt=3')).toBe('tab=1&tt=3')
  })
})
