// Pure core of the Ask_Box and the Question_Tracker (Requirement 7).
//
// - `isQuestionLengthValid` is the 1 to 500 character rule of `POST /events/{slug}/ask`.
// - `classifyAskResponse` checks the raw `postAsk` body against the exact
//   response shapes of docs/api.md and returns `unrecognized` for anything else.
// - The storage helpers keep the forwarded `question_id` values of one event in
//   `localStorage['questions:<crew>:<eventSlug>']` as a JSON `string[]`.

import type { DocumentSource, Locale, RefusalCode } from '../api/contractTypes.ts'

// ---------------------------------------------------------------------------
// Question length
// ---------------------------------------------------------------------------

export const ASK_MIN_LENGTH = 1
export const ASK_MAX_LENGTH = 500

/**
 * Number of characters in `q`, counted as Unicode code points, so an emoji
 * counts as one character as it does on the backend.
 */
export function questionLength(q: string): number {
  return Array.from(q).length
}

/** `true` when `q` has 1 to 500 characters (Requirement 7.1). */
export function isQuestionLengthValid(q: string): boolean {
  if (typeof q !== 'string') return false
  const length = questionLength(q)
  return length >= ASK_MIN_LENGTH && length <= ASK_MAX_LENGTH
}

// ---------------------------------------------------------------------------
// Response classifier
// ---------------------------------------------------------------------------

export type AskOutcome =
  | { kind: 'document'; answer: string; source: DocumentSource; locale: Locale }
  | { kind: 'faq'; answer: string; faqId: string; locale: Locale }
  | { kind: 'forwarded'; questionId: string }
  | { kind: 'refused'; code: RefusalCode }
  | { kind: 'unrecognized' }

const REFUSAL_CODES: readonly string[] = ['opinion_refused', 'out_of_scope'] satisfies RefusalCode[]

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** `true` when `value` has exactly the keys in `keys`, no more and no fewer. */
function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isLocaleValue(value: unknown): value is Locale {
  return value === 'id' || value === 'en'
}

const UNRECOGNIZED: AskOutcome = { kind: 'unrecognized' }

/**
 * Classifies the body of `POST /events/{slug}/ask` (Requirement 7.14).
 *
 * The value is an answer, a forwarded response or a refusal only when it
 * matches that Contract shape exactly: the same keys, no extra keys and the
 * right types. Every other value is `unrecognized`. Pure and total.
 */
export function classifyAskResponse(value: unknown): AskOutcome {
  if (!isPlainObject(value)) return UNRECOGNIZED

  if (hasExactKeys(value, ['answer', 'source', 'locale'])) {
    const { answer, source, locale } = value
    if (!isString(answer) || !isLocaleValue(locale) || !isPlainObject(source)) return UNRECOGNIZED
    if (
      source.kind === 'document' &&
      hasExactKeys(source, ['kind', 'document', 'section', 'quote']) &&
      isString(source.document) &&
      isString(source.section) &&
      isString(source.quote)
    ) {
      return {
        kind: 'document',
        answer,
        locale,
        source: { kind: 'document', document: source.document, section: source.section, quote: source.quote },
      }
    }
    if (source.kind === 'faq' && hasExactKeys(source, ['kind', 'faq_id']) && isString(source.faq_id)) {
      return { kind: 'faq', answer, faqId: source.faq_id, locale }
    }
    return UNRECOGNIZED
  }

  if (hasExactKeys(value, ['forwarded', 'question_id'])) {
    const { forwarded, question_id } = value
    if (forwarded === true && isString(question_id) && question_id !== '') {
      return { kind: 'forwarded', questionId: question_id }
    }
    return UNRECOGNIZED
  }

  if (hasExactKeys(value, ['refused'])) {
    const { refused } = value
    if (isString(refused) && REFUSAL_CODES.includes(refused)) {
      return { kind: 'refused', code: refused as RefusalCode }
    }
    return UNRECOGNIZED
  }

  return UNRECOGNIZED
}

// ---------------------------------------------------------------------------
// Question id storage
// ---------------------------------------------------------------------------

/** Minimal `Storage` surface, so tests can pass their own. */
export type QuestionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** `localStorage` key of the forwarded question ids of one event (design, "Client-only local state"). */
export function questionsStorageKey(crew: string, slug: string): string {
  return `questions:${crew}:${slug}`
}

/** Serializes a list of ids. `parseQuestionIds(serializeQuestionIds(ids))` equals `ids` (Requirement 7.15). */
export function serializeQuestionIds(ids: readonly string[]): string {
  return JSON.stringify(ids)
}

/** Parses a stored value. Missing or malformed values read as an empty list; non-string entries are dropped. */
export function parseQuestionIds(raw: string | null): string[] {
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function defaultStorage(): QuestionStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    // Accessing `localStorage` can throw when storage is disabled.
    return null
  }
}

/** Reads the saved ids of one event. Unreadable storage reads as empty. */
export function loadQuestionIds(
  crew: string,
  slug: string,
  storage: QuestionStorage | null = defaultStorage(),
): string[] {
  if (storage === null) return []
  try {
    return parseQuestionIds(storage.getItem(questionsStorageKey(crew, slug)))
  } catch {
    return []
  }
}

/** Saves the ids of one event; an empty list removes the key. Storage failures are ignored. */
export function saveQuestionIds(
  crew: string,
  slug: string,
  ids: readonly string[],
  storage: QuestionStorage | null = defaultStorage(),
): void {
  if (storage !== null) {
    try {
      const key = questionsStorageKey(crew, slug)
      if (ids.length === 0) storage.removeItem(key)
      else storage.setItem(key, serializeQuestionIds(ids))
    } catch {
      // Storage disabled or full: the tracker still shows the id for this page view.
    }
  }
  notifyQuestionIdsChanged(crew, slug)
}

/** Appends `id` unless it is already saved, and returns the new list (Requirement 7.5). */
export function addQuestionId(
  crew: string,
  slug: string,
  id: string,
  storage: QuestionStorage | null = defaultStorage(),
): string[] {
  const ids = loadQuestionIds(crew, slug, storage)
  const next = ids.includes(id) ? ids : [...ids, id]
  saveQuestionIds(crew, slug, next, storage)
  return next
}

/** Removes every copy of `id` and keeps the other ids in order (Requirement 7.9). */
export function removeQuestionId(
  crew: string,
  slug: string,
  id: string,
  storage: QuestionStorage | null = defaultStorage(),
): string[] {
  const next = loadQuestionIds(crew, slug, storage).filter((saved) => saved !== id)
  saveQuestionIds(crew, slug, next, storage)
  return next
}

// ---------------------------------------------------------------------------
// Change notification
// ---------------------------------------------------------------------------

type Listener = () => void

const listeners = new Map<string, Set<Listener>>()

/**
 * Subscribes to changes of the saved ids of one event made through
 * `saveQuestionIds` in this page, so the Question_Tracker picks up an id the
 * Ask_Box just saved. Returns the unsubscribe function.
 */
export function subscribeQuestionIds(crew: string, slug: string, listener: Listener): () => void {
  const key = questionsStorageKey(crew, slug)
  let set = listeners.get(key)
  if (set === undefined) {
    set = new Set()
    listeners.set(key, set)
  }
  set.add(listener)
  return () => {
    const current = listeners.get(key)
    if (current === undefined) return
    current.delete(listener)
    if (current.size === 0) listeners.delete(key)
  }
}

function notifyQuestionIdsChanged(crew: string, slug: string): void {
  const set = listeners.get(questionsStorageKey(crew, slug))
  if (set === undefined) return
  for (const listener of [...set]) listener()
}
