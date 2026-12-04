// UI features whose endpoints the backend does not provide (yet). They stay
// hidden unless `VITE_FEATURES` lists them, so the UI never shows a panel that
// can only fail. Read once at build time.

/** Feature ids that are off by default. */
export const OPTIONAL_FEATURES = ['program_upload', 'checkin', 'promos', 'handover', 'roster_edit'] as const

export type OptionalFeature = (typeof OPTIONAL_FEATURES)[number]

/** Parses a comma or space separated list, e.g. `"checkin, promos"`. Unknown ids are ignored. */
export function parseFeatures(raw: string | undefined): ReadonlySet<OptionalFeature> {
  const known = new Set<string>(OPTIONAL_FEATURES)
  return new Set(
    (raw ?? '')
      .split(/[\s,]+/)
      .map((id) => id.trim())
      .filter((id): id is OptionalFeature => known.has(id)),
  )
}

const ENABLED = parseFeatures(import.meta.env.VITE_FEATURES)

/** True when `VITE_FEATURES` turns the feature on. */
export function isFeatureEnabled(feature: OptionalFeature): boolean {
  return ENABLED.has(feature)
}
