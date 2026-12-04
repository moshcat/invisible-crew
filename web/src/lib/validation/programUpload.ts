// Program upload helpers for the Program_Panel (Requirements 13.2, 13.3, 13.4).
//
// `validateProgramFiles` is a pure check of a file selection against the
// `POST /programs` limits in docs/api.md, run before any request is sent. It
// returns the Contract's own error codes so the panel translates them with the
// same `errors.<code>` catalog entries it uses for server responses.
//
// `buildProgramForm` builds the multipart body exactly like `uploadProgram` in
// contractApi.ts: the text fields first, then one `file` part per file in the
// selected order, so `part_index` from the server matches the selection index.
import type { ProgramFileType, UploadProgramRequest } from '../api/contractTypes.ts'

/** Accepted MIME types for `file` parts (docs/api.md, `POST /programs`). */
export const PROGRAM_ACCEPTED_TYPES: readonly ProgramFileType[] = [
  'image/jpeg',
  'image/png',
  'application/pdf',
  'text/plain',
  'text/markdown',
]

/** Value for the picker's `accept` attribute; extensions cover browsers that send no type. */
export const PROGRAM_FILE_ACCEPT = [...PROGRAM_ACCEPTED_TYPES, '.jpg', '.jpeg', '.png', '.pdf', '.txt', '.md'].join(',')

export const PROGRAM_MAX_FILES = 5
export const PROGRAM_MAX_FILE_BYTES = 10 * 1024 * 1024
export const PROGRAM_MAX_TOTAL_BYTES = 25 * 1024 * 1024

/** Used when the browser reports no type, as it often does for `.md` files. */
const TYPE_BY_EXTENSION: Record<string, ProgramFileType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
}

/** The part of a `File` the validator reads. */
export type ProgramFileLike = Pick<File, 'name' | 'size' | 'type'>

export type ProgramFileError =
  | { code: 'file_required' }
  | { code: 'too_many_files'; max: number }
  | { code: 'file_type_unsupported'; partIndex: number; fileName: string; accepted: ProgramFileType[] }
  /** `partIndex`/`fileName` are `null` when only the total size is over the limit. */
  | { code: 'file_too_large'; partIndex: number | null; fileName: string | null; maxBytes: number }

export type ProgramFileValidation = { ok: true } | { ok: false; error: ProgramFileError }

/**
 * MIME type of a selected file, without parameters, falling back to the file
 * extension when the browser reports none (same rule as the mock backend).
 */
export function programFileType(file: ProgramFileLike): string {
  const type = file.type.split(';')[0].trim().toLowerCase()
  if (type !== '' && type !== 'application/octet-stream') return type
  const extension = file.name.includes('.') ? (file.name.split('.').pop() ?? '').toLowerCase() : ''
  return Object.hasOwn(TYPE_BY_EXTENSION, extension) ? TYPE_BY_EXTENSION[extension] : type
}

function isAcceptedType(type: string): type is ProgramFileType {
  return (PROGRAM_ACCEPTED_TYPES as readonly string[]).includes(type)
}

/**
 * Checks a selection against the Contract's limits, in the backend's order:
 * count, then type, then per-file size, then total size. The first violation
 * wins; per-file errors name the first offending file by its selection index.
 */
export function validateProgramFiles(files: readonly ProgramFileLike[]): ProgramFileValidation {
  if (files.length === 0) return { ok: false, error: { code: 'file_required' } }
  if (files.length > PROGRAM_MAX_FILES) {
    return { ok: false, error: { code: 'too_many_files', max: PROGRAM_MAX_FILES } }
  }

  const unsupported = files.findIndex((file) => !isAcceptedType(programFileType(file)))
  if (unsupported !== -1) {
    return {
      ok: false,
      error: {
        code: 'file_type_unsupported',
        partIndex: unsupported,
        fileName: files[unsupported].name,
        accepted: [...PROGRAM_ACCEPTED_TYPES],
      },
    }
  }

  const tooLarge = files.findIndex((file) => file.size > PROGRAM_MAX_FILE_BYTES)
  if (tooLarge !== -1) {
    return {
      ok: false,
      error: {
        code: 'file_too_large',
        partIndex: tooLarge,
        fileName: files[tooLarge].name,
        maxBytes: PROGRAM_MAX_FILE_BYTES,
      },
    }
  }

  const total = files.reduce((sum, file) => sum + file.size, 0)
  if (total > PROGRAM_MAX_TOTAL_BYTES) {
    return {
      ok: false,
      error: { code: 'file_too_large', partIndex: null, fileName: null, maxBytes: PROGRAM_MAX_TOTAL_BYTES },
    }
  }

  return { ok: true }
}

/**
 * Name of the file at a server-returned `part_index`, or `null` when the index
 * is missing, not an integer, or out of range (Requirement 13.16).
 */
export function fileNameAtPartIndex(files: readonly ProgramFileLike[], partIndex: unknown): string | null {
  if (typeof partIndex !== 'number' || !Number.isInteger(partIndex)) return null
  if (partIndex < 0 || partIndex >= files.length) return null
  return files[partIndex].name
}

/**
 * Multipart body for `POST /programs`, identical to the one `uploadProgram`
 * sends: `slug`, optional `title` and `timezone`, then one `file` part per file
 * in the selected order (Requirement 13.4).
 */
export function buildProgramForm(request: UploadProgramRequest): FormData {
  const form = new FormData()
  form.append('slug', request.slug)
  if (request.title !== undefined) form.append('title', request.title)
  if (request.timezone !== undefined) form.append('timezone', request.timezone)
  for (const file of request.files) form.append('file', file, file.name)
  return form
}
