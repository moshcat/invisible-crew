// Mock handler for `GET /crew` (docs/api.md, "Crew").

import { http, type AnyHandler } from 'msw'
import { crewState, jsonResponse, requestLocale, route, type MockCrewBinding } from './shared.ts'

export function crewHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.get(route(binding, '/crew'), ({ request }) => {
      const state = crewState(binding)
      return jsonResponse(state.crew, requestLocale(request, state.crew))
    }),
  ]
}
