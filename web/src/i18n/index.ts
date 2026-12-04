// Locale_Resolver, Translator and Intl helpers.
//
// Every user-facing string comes from `id.json` or `en.json` through `t()`
// (Requirement 2.1). Only catalog keys go into `t()`. Data values from the API
// (titles, names, agenda items, organizer answers, quoted sources) are rendered
// as they are and never pass through the Translator (Requirement 2.12).

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { isApiError } from '../lib/api/apiClient.ts'
import type { Locale } from '../lib/api/contractTypes.ts'
import enCatalog from './en.json'
import idCatalog from './id.json'

export type { Locale }

/** Every key of the message catalogs. `id.json` is the reference catalog. */
export type MessageKey = keyof typeof idCatalog

export type Catalog = Record<MessageKey, string>

/** Values interpolated into `{name}` placeholders, always as plain text. */
export type MessageVars = Record<string, string | number>

export const SUPPORTED_LOCALES: readonly Locale[] = ['id', 'en']

export const DEFAULT_LOCALE: Locale = 'id'

/** `localStorage` key of the user's saved locale choice (Requirement 2.6). */
export const LOCALE_STORAGE_KEY = 'locale'

// Typing `en` as `Catalog` makes the build fail when `en.json` lacks a key of `id.json`.
const en: Catalog = enCatalog
const id: Catalog = idCatalog

export const catalogs: Readonly<Record<Locale, Readonly<Record<string, string>>>> = { id, en }

export function isLocale(value: unknown): value is Locale {
  return value === 'id' || value === 'en'
}

// ---------------------------------------------------------------------------
// Locale_Resolver
// ---------------------------------------------------------------------------

export type ResolveLocaleInput = {
  /** The user's saved choice from `localStorage`, if any. */
  saved: string | null
  /** `default_locale` of the Crew_Config, or `null` before it loads. */
  crewDefault: string | null
  /**
   * Browser language tags, e.g. `navigator.languages`. Each entry may also be
   * an Accept-Language-like list such as `en-US,en;q=0.9,id;q=0.8`.
   */
  browserLanguages: readonly string[]
  /** `locales` of the Crew_Config, or `null` before it loads. */
  crewLocales: readonly string[] | null
}

/**
 * Splits an Accept-Language-like string into its language tags, highest
 * `q` first (stable for equal weights). Tags with `q=0` are dropped. Never throws.
 */
export function parseLanguageTags(input: string): string[] {
  if (typeof input !== 'string') return []
  const entries: { tag: string; q: number; index: number }[] = []
  input.split(',').forEach((part, index) => {
    const [rawTag, ...params] = part.split(';')
    const tag = rawTag.trim()
    if (tag === '') return
    let q = 1
    for (const param of params) {
      const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param)
      if (match) {
        const value = Number.parseFloat(match[1])
        if (Number.isFinite(value)) q = value
      }
    }
    if (q > 0) entries.push({ tag, q, index })
  })
  entries.sort((a, b) => b.q - a.q || a.index - b.index)
  return entries.map((entry) => entry.tag)
}

/** Maps a language tag such as `en-US`, `ID` or `en_GB` to a supported locale, or `null`. */
export function localeFromTag(tag: string): Locale | null {
  if (typeof tag !== 'string') return null
  const primary = tag.trim().split(/[-_]/)[0].toLowerCase()
  return isLocale(primary) ? primary : null
}

/**
 * Picks the initial locale (Requirements 2.3, 2.4, 2.13). It returns the first of:
 *
 * 1. `saved`, when it is exactly `id` or `en`;
 * 2. `crewDefault`, when it is exactly `id` or `en`;
 * 3. the first browser language whose primary subtag is `id` or `en`;
 * 4. `id`.
 *
 * When `crewLocales` is known, a candidate from steps 1 to 3 that is not in it is
 * skipped and resolution continues with the next candidate. The function is
 * pure and total: it always returns `id` or `en` and never throws.
 */
export function resolveLocale(input: ResolveLocaleInput): Locale {
  try {
    const allowed = Array.isArray(input?.crewLocales)
      ? input.crewLocales.filter(isLocale)
      : null
    const accepts = (candidate: Locale | null): candidate is Locale =>
      candidate !== null && (allowed === null || allowed.includes(candidate))

    const saved = isLocale(input?.saved) ? input.saved : null
    if (accepts(saved)) return saved

    const crewDefault = isLocale(input?.crewDefault) ? input.crewDefault : null
    if (accepts(crewDefault)) return crewDefault

    const browser = Array.isArray(input?.browserLanguages) ? input.browserLanguages : []
    for (const entry of browser) {
      for (const tag of parseLanguageTags(entry)) {
        const locale = localeFromTag(tag)
        if (accepts(locale)) return locale
      }
    }
  } catch {
    // Unreadable input: fall through to the default.
  }
  return DEFAULT_LOCALE
}

// ---------------------------------------------------------------------------
// Active locale store
// ---------------------------------------------------------------------------

function readSavedLocale(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCALE_STORAGE_KEY)
  } catch {
    // Storage can throw when it is disabled (private mode, sandboxed iframe).
    return null
  }
}

function writeSavedLocale(locale: Locale): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // The choice still applies for this page view.
  }
}

function readBrowserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return []
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages
  }
  return typeof navigator.language === 'string' ? [navigator.language] : []
}

function setDocumentLang(locale: Locale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale
}

let activeLocale: Locale = resolveLocale({
  saved: readSavedLocale(),
  crewDefault: null,
  browserLanguages: readBrowserLanguages(),
  crewLocales: null,
})

const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The active locale, read by `t()` and the Intl helpers. */
export function getLocale(): Locale {
  return activeLocale
}

/**
 * Makes `locale` the active locale without saving it, sets `<html lang>`
 * (Requirement 2.5) and re-renders every `useLocale` consumer.
 */
export function applyLocale(locale: Locale): void {
  if (!isLocale(locale)) return
  setDocumentLang(locale)
  if (locale === activeLocale) return
  activeLocale = locale
  for (const listener of listeners) listener()
}

/** Saves the user's choice in `localStorage` and applies it without a reload (Requirement 2.6). */
export function setLocale(locale: string): void {
  if (!isLocale(locale)) return
  writeSavedLocale(locale)
  applyLocale(locale)
}

export type LocaleCrewInput = {
  default_locale?: string | null
  locales?: readonly string[] | null
}

/**
 * Subscribes a component to the active locale.
 *
 * Pass the loaded Crew_Config (or `null` while it loads). When it is present,
 * the locale is re-resolved with its `default_locale` and `locales`, so a saved
 * choice or browser language the crew does not offer is skipped (Requirement 2.4).
 */
export function useLocale(crew?: LocaleCrewInput | null): {
  locale: Locale
  setLocale: (locale: string) => void
} {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale)

  const crewDefault = crew?.default_locale ?? null
  const crewLocalesKey = Array.isArray(crew?.locales) ? crew.locales.join(',') : null

  useEffect(() => {
    if (crewLocalesKey === null && crewDefault === null) return
    applyLocale(
      resolveLocale({
        saved: readSavedLocale(),
        crewDefault,
        browserLanguages: readBrowserLanguages(),
        crewLocales: crewLocalesKey === null ? null : crewLocalesKey.split(','),
      }),
    )
  }, [crewDefault, crewLocalesKey])

  useEffect(() => {
    setDocumentLang(locale)
  }, [locale])

  const change = useCallback((next: string) => setLocale(next), [])
  return { locale, setLocale: change }
}

// ---------------------------------------------------------------------------
// Translator
// ---------------------------------------------------------------------------

function hasMessage(catalog: Readonly<Record<string, string>>, key: string): boolean {
  return Object.hasOwn(catalog, key) && typeof catalog[key] === 'string'
}

/** Replaces `{name}` placeholders with `vars[name]` in one pass. Unknown placeholders stay as they are. */
export function interpolate(message: string, vars?: MessageVars): string {
  if (vars === undefined) return message
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : placeholder,
  )
}

function warnMissing(key: string, locale: Locale): void {
  if (import.meta.env.DEV) console.warn(`[i18n] Missing message "${key}" for locale "${locale}"`)
}

/**
 * Looks up `key` in `catalogs[locale]`, falls back to the `id` catalog and logs
 * a warning in development when the key is missing (Requirement 2.11).
 * Returns the key itself only when no catalog has it. Never throws.
 */
export function translateWith(
  source: Readonly<Record<Locale, Readonly<Record<string, string>>>>,
  locale: Locale,
  key: string,
  vars?: MessageVars,
): string {
  const active = source[locale] ?? {}
  if (hasMessage(active, key)) return interpolate(active[key], vars)
  warnMissing(key, locale)
  const fallback = source[DEFAULT_LOCALE] ?? {}
  if (hasMessage(fallback, key)) return interpolate(fallback[key], vars)
  return key
}

/** Translates a catalog key in the active locale (Requirements 2.1, 2.11, 21.5). */
export function t(key: MessageKey, vars?: MessageVars): string {
  return translateWith(catalogs, activeLocale, key, vars)
}

/** Catalog key for an error or refusal code, or `null` when the catalogs have none. */
export function errorMessageKey(code: string): MessageKey | null {
  if (typeof code !== 'string' || code === '') return null
  const key = `errors.${code}`
  return hasMessage(id, key) ? (key as MessageKey) : null
}

/**
 * Translated message for an `error.code`, a refusal code or `network_error`
 * (Requirements 21.1, 21.2). Unknown codes get the generic message, so a raw
 * code is never shown as the only text (Requirement 21.3).
 */
export function translateError(code: string, vars?: MessageVars): string {
  return t(errorMessageKey(code) ?? 'errors.generic', vars)
}

/**
 * Translated message for any thrown value. `ApiError` codes go through
 * `translateError`; everything else gets the generic message.
 * `error.details` is never shown as prose (Requirement 21.4).
 */
export function translateApiError(error: unknown): string {
  return translateError(isApiError(error) ? error.code : '')
}

// ---------------------------------------------------------------------------
// Intl formatting (Requirement 2.9)
// ---------------------------------------------------------------------------

const INTL_LOCALES: Record<Locale, string> = { id: 'id-ID', en: 'en-US' }

/** BCP 47 tag used with `Intl`: `id-ID` for `id`, `en-US` for `en`. */
export function intlLocale(locale: Locale = activeLocale): string {
  return INTL_LOCALES[locale] ?? INTL_LOCALES[DEFAULT_LOCALE]
}

function formatInstant(
  value: string,
  timeZone: string | undefined,
  options: Intl.DateTimeFormatOptions,
  locale: Locale,
): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), { ...options, timeZone }).format(date)
  } catch {
    // Unknown time zone: show the raw value instead of a wrong local time.
    return value
  }
}

/** Formats an ISO 8601 datetime as a time of day in the event's `timeZone`, e.g. `09.00` / `9:00 AM`. */
export function formatTime(value: string, timeZone: string, locale: Locale = activeLocale): string {
  return formatInstant(value, timeZone, { timeStyle: 'short' }, locale)
}

/** Formats an ISO 8601 datetime as date and time in the event's `timeZone`. */
export function formatDateTime(
  value: string,
  timeZone: string,
  locale: Locale = activeLocale,
): string {
  return formatInstant(
    value,
    timeZone,
    { dateStyle: 'medium', timeStyle: 'short' },
    locale,
  )
}

/**
 * Formats a calendar date. A `YYYY-MM-DD` value is already a date in the
 * event's timezone, so it is formatted as that calendar day with no shift.
 * A full ISO datetime is converted to its date in `timeZone` (pass the event's timezone).
 */
export function formatDate(
  value: string,
  timeZone?: string,
  locale: Locale = activeLocale,
  options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
): string {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (dateOnly) {
    const [, y, m, d] = dateOnly
    const iso = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).toISOString()
    return formatInstant(iso, 'UTC', options, locale)
  }
  return formatInstant(value, timeZone, options, locale)
}

/** Formats a number with the active locale's separators. */
export function formatNumber(
  value: number,
  locale: Locale = activeLocale,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value)
}

/** Formats a share from 0 to 1 as a percentage, e.g. `0.42` → `42%`. */
export function formatPercent(value: number, locale: Locale = activeLocale): string {
  return formatNumber(value, locale, { style: 'percent', maximumFractionDigits: 1 })
}
