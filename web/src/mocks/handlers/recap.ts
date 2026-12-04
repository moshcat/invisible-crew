// Mock handlers for recap and lessons (docs/api.md, "Recap, lessons, handover"):
//
// - `GET  /events/{slug}/recap`   Organizer
// - `POST /events/{slug}/lessons` Organizer
//
// Lessons live in memory per crew state. Statistics are a small fixed sample.

import { http, type AnyHandler } from 'msw'
import type { FieldError, Lesson, RecapResponse } from '../../lib/api/contractTypes.ts'
import { crewNowMs, type MockCrewState } from '../state.ts'
import { formatIso } from '../time.ts'
import {
  checkOrganizer,
  crewState,
  errorResponse,
  jsonResponse,
  randomId,
  readJsonObject,
  requestLocale,
  route,
  unknownFields,
  validationFailed,
  type MockCrewBinding,
} from './shared.ts'

type SlugParams = { slug: string }

const lessonsByState = new WeakMap<MockCrewState, Map<string, Lesson[]>>()

function lessonsOf(state: MockCrewState, slug: string): Lesson[] {
  let bySlug = lessonsByState.get(state)
  if (bySlug === undefined) {
    bySlug = new Map()
    lessonsByState.set(state, bySlug)
  }
  let lessons = bySlug.get(slug)
  if (lessons === undefined) {
    lessons = []
    bySlug.set(slug, lessons)
  }
  return lessons
}

function exists(state: MockCrewState, slug: string): boolean {
  return state.events.has(slug) || state.series.has(slug) || state.programs.has(slug)
}

export function recapHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.get<SlugParams>(route(binding, '/events/:slug/recap'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale)
      if (denied !== null) return denied
      if (!exists(state, params.slug)) return errorResponse(404, 'not_found', locale, { resource: 'event' })

      const body: RecapResponse = {
        slug: params.slug,
        held: 3,
        upcoming: 3,
        attendees_unique: 38,
        checkins_total: 94,
        checkins_avg: 31.3,
        returning_rate: 0.71,
        by_date: [
          { date: '2027-01-09', checkins: 34, delay_minutes: 0 },
          { date: '2027-01-16', checkins: 31, delay_minutes: 10 },
          { date: '2027-01-23', checkins: 29, delay_minutes: 0 },
        ],
        lessons: lessonsOf(state, params.slug).map((l) => ({ ...l })),
      }
      return jsonResponse(body, locale)
    }),

    http.post<SlugParams>(route(binding, '/events/:slug/lessons'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const errors: FieldError[] = unknownFields(body, ['text'])
      const text = body.text
      if (text === undefined) errors.push({ path: 'text', code: 'required' })
      else if (typeof text !== 'string') errors.push({ path: 'text', code: 'invalid' })
      else if ([...text].length < 1) errors.push({ path: 'text', code: 'too_short' })
      else if ([...text].length > 1000) errors.push({ path: 'text', code: 'too_long' })
      if (errors.length > 0) return validationFailed(errors, locale)
      if (!exists(state, params.slug)) return errorResponse(404, 'not_found', locale, { resource: 'event' })

      const nowMs = crewNowMs(state)
      const lesson: Lesson = {
        id: `les_${randomId(6, 'abcdefghijklmnopqrstuvwxyz0123456789')}`,
        text: text as string,
        created_at: formatIso(nowMs, '+00:00'),
      }
      lessonsOf(state, params.slug).push(lesson)
      return jsonResponse(lesson, locale, { status: 201 })
    }),
  ]
}
