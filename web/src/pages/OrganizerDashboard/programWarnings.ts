// Pure helpers for the Program_Panel's draft warnings (Requirements 13.7, 13.8).
//
// `warningMessageKey` maps a warning `code` to its catalog key, with a generic
// fallback for codes this client does not know. `parseWarningPath` and the
// `warningTargets*` helpers resolve a warning `path` (e.g. `phases[4].sessions[0]`,
// `phases[*].sessions[*]`) to the phase or session it points to, so the panel
// can highlight it. A path that does not resolve highlights nothing.

import type { MessageKey } from '../../i18n/index.ts'
import type { DraftWarning } from '../../lib/api/contractTypes.ts'

const WARNING_KEYS: Readonly<Record<string, MessageKey>> = {
  min_minutes_defaulted: 'warnings.min_minutes_defaulted',
  timezone_defaulted: 'warnings.timezone_defaulted',
  date_inferred: 'warnings.date_inferred',
  low_confidence: 'warnings.low_confidence',
  source_conflict: 'warnings.source_conflict',
}

/** Catalog key of a warning code; `warnings.generic` for any other code. */
export function warningMessageKey(code: string): MessageKey {
  return typeof code === 'string' && Object.hasOwn(WARNING_KEYS, code) ? WARNING_KEYS[code] : 'warnings.generic'
}

/** An index into `phases` or `sessions`, or `'*'` for all items. */
export type PathIndex = number | '*'

export type WarningTarget = {
  phase: PathIndex
  /** `undefined` when the path points at the phase itself (or one of its fields). */
  session?: PathIndex
}

const PATH_PATTERN = /^phases\[(\d+|\*)\](?:\.sessions\[(\d+|\*)\])?(?:\.[A-Za-z_][\w]*)?$/

function toIndex(raw: string): PathIndex {
  return raw === '*' ? '*' : Number.parseInt(raw, 10)
}

/** Resolves a warning `path` to a phase or session target, or `null` when it does not point to one. */
export function parseWarningPath(path: string): WarningTarget | null {
  if (typeof path !== 'string') return null
  const match = PATH_PATTERN.exec(path.trim())
  if (match === null) return null
  const target: WarningTarget = { phase: toIndex(match[1]) }
  if (match[2] !== undefined) target.session = toIndex(match[2])
  return target
}

function matches(index: PathIndex, actual: number): boolean {
  return index === '*' || index === actual
}

/** True when `path` points at the phase at `phaseIndex` itself (not one of its sessions). */
export function warningTargetsPhase(path: string, phaseIndex: number): boolean {
  const target = parseWarningPath(path)
  return target !== null && target.session === undefined && matches(target.phase, phaseIndex)
}

/** True when `path` points at session `sessionIndex` of phase `phaseIndex`. */
export function warningTargetsSession(path: string, phaseIndex: number, sessionIndex: number): boolean {
  const target = parseWarningPath(path)
  return (
    target !== null &&
    target.session !== undefined &&
    matches(target.phase, phaseIndex) &&
    matches(target.session, sessionIndex)
  )
}

/** Indexes (in `warnings`) of the warnings that point at the given phase. */
export function phaseWarningIndexes(warnings: readonly DraftWarning[], phaseIndex: number): number[] {
  const out: number[] = []
  warnings.forEach((warning, index) => {
    if (warningTargetsPhase(warning.path, phaseIndex)) out.push(index)
  })
  return out
}

/** Indexes (in `warnings`) of the warnings that point at the given session. */
export function sessionWarningIndexes(
  warnings: readonly DraftWarning[],
  phaseIndex: number,
  sessionIndex: number,
): number[] {
  const out: number[] = []
  warnings.forEach((warning, index) => {
    if (warningTargetsSession(warning.path, phaseIndex, sessionIndex)) out.push(index)
  })
  return out
}
