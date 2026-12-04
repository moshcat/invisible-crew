import type { ComponentType } from 'react'
import { useParams } from 'react-router-dom'
import { t, useLocale } from '../../i18n/index.ts'
import { useCrew } from '../../lib/crew/crewContext.ts'
import { renderPlugins } from '../../plugins/registry.tsx'
import CheckinPanel from './CheckinPanel.tsx'
import DelayPanel from './DelayPanel.tsx'
import ProgramPanel from './ProgramPanel.tsx'
import QuestionInbox from './QuestionInbox.tsx'
import PromosPanel from '../../plugins/PromosPanel.tsx'
import RecapPanel from './RecapPanel.tsx'
import SeriesPanel from './SeriesPanel.tsx'
import { organizerSectionsFor, type OrganizerSectionId } from './organizerSections.ts'
import TokenGate from './TokenGate.tsx'

/** Props every Organizer section receives. Never includes the token. */
export type OrganizerSectionProps = {
  /** Event or series slug from the route. */
  slug: string
}

/**
 * Panel of each section slot. Tasks 9–13 add their panel here
 * (Delay_Panel, Question_Inbox, Series_Panel, Program_Panel). A slot without a
 * component renders nothing.
 */
const SECTION_COMPONENTS: Partial<Record<OrganizerSectionId, ComponentType<OrganizerSectionProps>>> = {
  // `delay` is rendered by the `molor` plugin slot when listed; see organizerSections.ts.
  delay: DelayPanel,
  questions: QuestionInbox,
  series: SeriesPanel,
  program: ProgramPanel,
  checkin: CheckinPanel,
  recap: RecapPanel,
  promos: PromosPanel,
}

/**
 * Organizer_Dashboard at `/:crew/o/:slug`, behind the `TokenGate` (Requirement 9).
 * Sections come from the Crew_Config's roles and kind (`organizerSections.ts`).
 */
export default function OrganizerDashboard() {
  const { slug = '' } = useParams()
  const { crew } = useCrew()

  return (
    <TokenGate crew={crew} slug={slug}>
      <DashboardSections slug={slug} />
    </TokenGate>
  )
}

function DashboardSections({ slug }: { slug: string }) {
  useLocale()
  const { config } = useCrew()
  const sections = organizerSectionsFor(config)

  return (
    <section
      data-page="organizer-dashboard"
      data-slug={slug}
      data-kind={config.kind}
      aria-labelledby="organizer-dashboard-heading"
      className="flex flex-col gap-6"
    >
      <h2 id="organizer-dashboard-heading" className="text-xl font-semibold">
        {t('organizer.heading')}
      </h2>
      {sections.map((id) => {
        const Section = SECTION_COMPONENTS[id]
        return (
          <div key={id} data-section={id}>
            {Section !== undefined ? <Section slug={slug} /> : null}
          </div>
        )
      })}
      {renderPlugins(config.plugins, { slug })}
    </section>
  )
}
