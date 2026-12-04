// Which Organizer_Dashboard sections a crew gets, decided only from its
// Crew_Config (`roles`, `kind`, `plugins`), never from the crew name.
//
// Tasks 9–13 fill the slots: each adds its panel to `OrganizerDashboard`'s
// `SECTION_COMPONENTS` map. Plugin slots (`roster`, `molor`, `phases`, ...)
// are rendered after these sections by `renderPlugins` (task 13.3).

import type { CrewConfig } from '../../lib/api/contractTypes.ts'
import { isFeatureEnabled } from '../../lib/features.ts'

export type OrganizerSectionId = 'delay' | 'questions' | 'series' | 'program' | 'checkin' | 'recap' | 'promos'

type SectionRule = {
  id: OrganizerSectionId
  when: (config: Pick<CrewConfig, 'roles' | 'kind' | 'plugins'>) => boolean
}

function hasPlugin(config: Pick<CrewConfig, 'plugins'>, id: string): boolean {
  return config.plugins.some((plugin) => plugin.id === id)
}

/** Section rules in display order. */
export const ORGANIZER_SECTION_RULES: readonly SectionRule[] = [
  // Delay_Panel (10.1). When `molor` is listed, the plugin slot renders it instead, once (10.2).
  { id: 'delay', when: (c) => c.roles.includes('timekeeper') && !hasPlugin(c, 'molor') },
  // Question_Inbox, shown when the role `concierge` is enabled.
  { id: 'questions', when: (c) => c.roles.includes('concierge') },
  // Series_Panel for series crews, Program_Panel for program crews.
  // The backend has no program upload yet, so Program_Panel waits for `program_upload`.
  { id: 'series', when: (c) => c.kind === 'series' },
  { id: 'program', when: (c) => c.kind === 'program' && isFeatureEnabled('program_upload') },
  // Check-in panel for program crews (backend endpoint pending: `checkin`); Recap_Panel for the `archivist` role.
  { id: 'checkin', when: (c) => c.kind === 'program' && isFeatureEnabled('checkin') },
  { id: 'recap', when: (c) => c.roles.includes('archivist') },
  // Promos panel for the promoter role (backend endpoint pending: `promos`).
  // When promos is listed, the plugin slot renders it instead.
  { id: 'promos', when: (c) => c.roles.includes('promoter') && !hasPlugin(c, 'promos') && isFeatureEnabled('promos') },
]

/** The section ids to show for `config`, in display order. */
export function organizerSectionsFor(
  config: Pick<CrewConfig, 'roles' | 'kind' | 'plugins'>,
): OrganizerSectionId[] {
  return ORGANIZER_SECTION_RULES.filter((rule) => rule.when(config)).map((rule) => rule.id)
}
