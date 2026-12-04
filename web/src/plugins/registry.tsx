import type { ComponentType, ReactNode } from 'react'
import ErrorBoundary from '../components/ErrorBoundary.tsx'
import type { CrewPlugin } from '../lib/api/contractTypes.ts'
import { isFeatureEnabled } from '../lib/features.ts'
import DelayPanel from '../pages/OrganizerDashboard/DelayPanel.tsx'
import HandoverPanel from './HandoverPanel.tsx'
import PhasesPanel from './PhasesPanel.tsx'
import PromosPanel from './PromosPanel.tsx'
import RosterPanel from './RosterPanel.tsx'

/** Context every plugin may use. `config` of each plugin is passed through unchanged. */
export type PluginContext = {
  slug?: string
}

type PluginRenderer = (config: Record<string, unknown>, ctx: PluginContext) => ReactNode

function withSlug(Component: ComponentType<{ slug: string }>): PluginRenderer {
  return (_config, ctx) => (ctx.slug ? <Component slug={ctx.slug} /> : null)
}

/**
 * Plugin_Registry: plugin id -> renderer. Adding a plugin (`handover`, `promos`)
 * is one more entry here.
 */
export const PLUGIN_REGISTRY: Record<string, PluginRenderer> = {
  // Roster edit and swap wait for the backend (`roster_edit`); until then the panel is read-only.
  roster: (config, ctx) => (
    <RosterPanel config={config} slug={ctx.slug} editable={isFeatureEnabled('roster_edit')} />
  ),
  molor: withSlug(DelayPanel),
  // PhasesPanel reads `config.phases` and `config.timezone` from the plugin config.
  phases: (config) => <PhasesPanel config={config} />,
  // Only registered when the backend has their endpoints; otherwise skipped as unknown ids.
  ...(isFeatureEnabled('promos')
    ? { promos: (config: Record<string, unknown>, ctx: PluginContext) => <PromosPanel config={config} slug={ctx.slug} /> }
    : {}),
  ...(isFeatureEnabled('handover') ? { handover: withSlug(HandoverPanel) } : {}),
}

/**
 * Renders plugins in config order, skips unknown ids, and isolates each one in
 * its own ErrorBoundary (Requirement 14.14).
 */
export function renderPlugins(
  plugins: readonly CrewPlugin[],
  ctx: PluginContext = {},
  registry: Record<string, PluginRenderer> = PLUGIN_REGISTRY,
): ReactNode[] {
  const out: ReactNode[] = []
  plugins.forEach((plugin, index) => {
    if (!Object.hasOwn(registry, plugin.id)) return
    out.push(
      <div
        key={`${index}-${plugin.id}`}
        id={`plugin-${plugin.id}`}
        data-plugin={plugin.id}
        className="scroll-mt-4 rounded-md border border-line bg-panel p-4 shadow-sm lg:p-5"
      >
        <ErrorBoundary>{registry[plugin.id](plugin.config, ctx)}</ErrorBoundary>
      </div>,
    )
  })
  return out
}
