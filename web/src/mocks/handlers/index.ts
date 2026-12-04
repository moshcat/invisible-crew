// Builds the Mock_Layer handler list, shared by the browser worker and the
// Vitest Node server.
//
// Each sample crew is mounted at its own base URL (Requirement 4.3). The base
// URL comes from the crew map (`VITE_CREWS`) by looking up the crew name that
// the seed data returns from `GET /crew`, so no crew name is written here.
// Without a crew map (tests), each crew uses its seed's `defaultBaseUrl`,
// which matches `web/.env.example`.

import type { AnyHandler } from 'msw'
import type { CrewMap } from '../../lib/crew/crewRegistry.ts'
import { listMockCrews } from '../state.ts'
import { checkinHandlers } from './checkin.ts'
import { crewHandlers } from './crew.ts'
import { eventHandlers } from './events.ts'
import { handoverHandlers } from './handover.ts'
import { programHandlers } from './program.ts'
import { promoHandlers } from './promos.ts'
import { questionHandlers } from './questions.ts'
import { recapHandlers } from './recap.ts'
import { seriesHandlers } from './series.ts'
import type { MockCrewBinding } from './shared.ts'

export { MOCK_ORGANIZER_TOKEN } from './shared.ts'
export { resetMockState } from '../state.ts'

/** Where each sample crew is served. Crews missing from `crewMap` are not served. */
export function mockCrewBindings(crewMap?: CrewMap): MockCrewBinding[] {
  const bindings: MockCrewBinding[] = []
  for (const { name, defaultBaseUrl } of listMockCrews()) {
    let baseUrl = defaultBaseUrl
    if (crewMap !== undefined) {
      if (!Object.hasOwn(crewMap, name)) continue
      baseUrl = crewMap[name]
    }
    bindings.push({ crewName: name, baseUrl: baseUrl.replace(/\/+$/, '') })
  }
  return bindings
}

/** Every mock handler for every served crew. */
export function createMockHandlers(crewMap?: CrewMap): AnyHandler[] {
  return mockCrewBindings(crewMap).flatMap((binding) => [
    ...crewHandlers(binding),
    ...eventHandlers(binding),
    ...questionHandlers(binding),
    ...seriesHandlers(binding),
    ...programHandlers(binding),
    ...promoHandlers(binding),
    ...checkinHandlers(binding),
    ...recapHandlers(binding),
    ...handoverHandlers(binding),
  ])
}
