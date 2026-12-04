// Mock handler for `GET /programs/{slug}/handover` (Organizer, program crews only).

import { http, type AnyHandler } from 'msw'
import type { HandoverResponse } from '../../lib/api/contractTypes.ts'
import { crewNowMs } from '../state.ts'
import { formatIso } from '../time.ts'
import {
  checkKind,
  checkOrganizer,
  crewState,
  errorResponse,
  jsonResponse,
  requestLocale,
  route,
  type MockCrewBinding,
} from './shared.ts'

const CONTENT = {
  id: '# Serah terima\n\n## Tahapan\n- Pendaftaran bakal calon\n- Debat terbuka calon\n- Pemungutan suara\n\n## Kehadiran\n- Debat terbuka: 212 check-in\n\n## Pelajaran\n- Jeda debat molor 15 menit; siapkan MC cadangan.\n',
  en: '# Handover\n\n## Phases\n- Candidate registration\n- Open candidate debate\n- Voting\n\n## Attendance\n- Open debate: 212 check-ins\n\n## Lessons\n- The debate break ran 15 minutes long; keep a backup MC.\n',
}

export function handoverHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.get<{ slug: string }>(route(binding, '/programs/:slug/handover'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale)
      if (denied !== null) return denied
      const wrongKind = checkKind(state, 'program', locale)
      if (wrongKind !== null) return wrongKind
      const program = state.programs.get(params.slug)
      if (program === undefined) return errorResponse(404, 'not_found', locale, { resource: 'program' })
      if (program.status !== 'confirmed') return errorResponse(409, 'program_not_confirmed', locale)
      const body: HandoverResponse = {
        slug: params.slug,
        locale,
        generated_at: formatIso(crewNowMs(state), '+00:00'),
        format: 'markdown',
        content: locale === 'id' ? CONTENT.id : CONTENT.en,
        sections: ['phases', 'attendance', 'lessons'],
      }
      return jsonResponse(body, locale)
    }),
  ]
}
