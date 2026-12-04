/**
 * Maps `validation_failed` details to form fields (Requirement 12.9, Property 14).
 *
 * Pure: takes `details.fields` exactly as the server sent it (so it may be
 * malformed) and the field paths the form currently shows. Entries whose path
 * the form knows go to `byPath`; the first entry per path wins. Every other
 * entry is counted in `unmapped`, so the caller can show one page-level message.
 * Codes are kept as sent; the caller translates them and shows the generic
 * field message for a code it does not know.
 */
export type MappedFieldErrors = {
  /** Field path -> field error code as sent by the server. */
  byPath: Record<string, string>
  /** Number of entries that name no known field or are malformed. */
  unmapped: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function mapFieldErrors(fields: unknown, fieldPaths: readonly string[]): MappedFieldErrors {
  const known = new Set(fieldPaths)
  const byPath: Record<string, string> = {}
  let unmapped = 0
  if (!Array.isArray(fields)) return { byPath, unmapped }
  for (const entry of fields) {
    if (!isRecord(entry) || typeof entry.path !== 'string' || typeof entry.code !== 'string') {
      unmapped += 1
      continue
    }
    if (!known.has(entry.path)) {
      unmapped += 1
      continue
    }
    if (!Object.hasOwn(byPath, entry.path)) byPath[entry.path] = entry.code
  }
  return { byPath, unmapped }
}

/** `details.fields` of a `validation_failed` error, or `undefined`. */
export function validationFields(details: unknown): unknown {
  return isRecord(details) ? details.fields : undefined
}

/** The field error codes the catalogs translate under `field_errors.<code>`. */
export const KNOWN_FIELD_ERROR_CODES: readonly string[] = [
  'required',
  'invalid',
  'too_short',
  'too_long',
  'out_of_range',
  'unknown_field',
]
