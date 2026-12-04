// Pure helpers of the organizer "app window": nav items from the Crew_Config,
// search matching and the session rows of the "Today" column. Uses only data
// the existing endpoints already return. Never references a crew by name.

import type { MessageKey } from '../../i18n/index.ts'
import type { AppliedDelay, CrewConfig, CrewPlugin, TodaySession, TodayStatus } from '../../lib/api/contractTypes.ts'
import { PLUGIN_REGISTRY } from '../../plugins/registry.tsx'
import { organizerSectionsFor, type OrganizerSectionId } from './organizerSections.ts'

import type { DashboardIconName } from '../../components/Icon.tsx'

export type NavIcon = DashboardIconName

type NavBase = { key: string; labelKey: MessageKey; icon: NavIcon }

export type NavItem =
  | (NavBase & { kind: 'section'; section: OrganizerSectionId })
  | (NavBase & { kind: 'plugin'; plugin: CrewPlugin })

/** URL search parameter that holds the selected panel. */
export const PANEL_PARAM = 'panel'

const SECTION_NAV: Record<OrganizerSectionId, { icon: NavIcon; labelKey: MessageKey }> = {
  delay: { icon: 'clock', labelKey: 'dashboard.nav.delay' },
  questions: { icon: 'chat', labelKey: 'dashboard.nav.questions' },
  series: { icon: 'calendar', labelKey: 'series_panel.heading' },
  program: { icon: 'list', labelKey: 'program_panel.heading' },
  checkin: { icon: 'check', labelKey: 'checkin.heading' },
  recap: { icon: 'doc', labelKey: 'recap.heading' },
  promos: { icon: 'megaphone', labelKey: 'promos.heading' },
}

const PLUGIN_NAV: Record<string, { icon: NavIcon; labelKey: MessageKey }> = {
  roster: { icon: 'users', labelKey: 'roster_panel.heading' },
  molor: { icon: 'clock', labelKey: 'dashboard.nav.delay' },
  promos: { icon: 'megaphone', labelKey: 'promos.heading' },
  phases: { icon: 'layers', labelKey: 'phases_panel.heading' },
  handover: { icon: 'doc', labelKey: 'handover.heading' },
}

/**
 * One nav item per dashboard section (`organizerSections.ts`), then one per
 * listed plugin the Plugin_Registry knows, in config order. Unknown plugin ids
 * are skipped, as `renderPlugins` does (Requirement 14.2).
 */
export function navItemsFor(config: Pick<CrewConfig, 'roles' | 'kind' | 'plugins'>): NavItem[] {
  const items: NavItem[] = organizerSectionsFor(config).map((section) => ({
    kind: 'section',
    key: section,
    section,
    ...SECTION_NAV[section],
  }))
  const used = new Set<string>(items.map((item) => item.key))
  config.plugins.forEach((plugin, index) => {
    if (!Object.hasOwn(PLUGIN_REGISTRY, plugin.id)) return
    let key = `plugin-${plugin.id}`
    if (used.has(key)) key = `${key}-${index}`
    used.add(key)
    const nav = Object.hasOwn(PLUGIN_NAV, plugin.id)
      ? PLUGIN_NAV[plugin.id]
      : { icon: 'puzzle' as const, labelKey: 'dashboard.nav.plugin' as const }
    items.push({ kind: 'plugin', key, plugin, ...nav })
  })
  return items
}

/** True for the items that render the Delay_Panel (the section or the `molor` plugin). */
export function isDelayItem(item: NavItem): boolean {
  return item.kind === 'section' ? item.section === 'delay' : item.plugin.id === 'molor'
}

/** True for the Question_Inbox item. */
export function isQuestionsItem(item: NavItem): boolean {
  return item.kind === 'section' && item.section === 'questions'
}

/** The item for `requested` (the `panel` URL parameter), else the first item. */
export function activeItem(items: readonly NavItem[], requested: string | null): NavItem | undefined {
  return items.find((item) => item.key === requested) ?? items[0]
}

/** Case-insensitive substring match used by the dashboard search. An empty query matches everything. */
export function matchesQuery(text: string, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return needle === '' || text.toLocaleLowerCase().includes(needle)
}

export const STATUS_LABEL: Record<TodayStatus, MessageKey> = {
  none: 'dashboard.status.none',
  upcoming: 'dashboard.status.upcoming',
  live: 'dashboard.status.live',
  ended: 'dashboard.status.ended',
}

/**
 * Original start of a session moved by an applied `shift` delay, else `null`.
 * A `shift` moves every session that had not started when it was applied by
 * the same minutes; `compress` changes durations, so no single original time
 * can be shown for it.
 */
export function shiftedFrom(session: TodaySession, delay: AppliedDelay | null): string | null {
  if (delay === null || delay.plan !== 'shift' || session.state !== 'upcoming') return null
  const start = Date.parse(session.start)
  const appliedAt = Date.parse(delay.applied_at)
  if (Number.isNaN(start) || Number.isNaN(appliedAt) || start <= appliedAt) return null
  return new Date(start - delay.minutes * 60_000).toISOString()
}
