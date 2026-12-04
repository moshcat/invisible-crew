// Mock handlers for forwarded questions (docs/api.md, "Forwarded questions"):
//
// - `GET  /questions/{id}`          Public
// - `GET  /events/{slug}/questions` Organizer (concierge)
// - `POST /questions/{id}/answer`   Organizer (concierge)
//
// Questions are created by `POST /events/{slug}/ask` when it forwards.

import { http, type AnyHandler } from 'msw'
import type { FieldError, OrganizerQuestion, PublicQuestion } from '../../lib/api/contractTypes.ts'
import { eventNowMs, type MockCrewState, type MockQuestion } from '../state.ts'
import { formatIso } from '../time.ts'
import { normalizeQuestion } from './events.ts'
import {
  checkOrganizer,
  checkRole,
  checkText,
  crewState,
  errorResponse,
  jsonResponse,
  readJsonObject,
  requestLocale,
  route,
  unknownFields,
  validationFailed,
  type MockCrewBinding,
} from './shared.ts'

/** The contract shape: drops the internal `eventSlug`. */
function toOrganizerQuestion(question: MockQuestion): OrganizerQuestion {
  return {
    id: question.id,
    q: question.q,
    status: question.status,
    answer: question.answer,
    locale: question.locale,
    asked_at: question.asked_at,
    answered_at: question.answered_at,
    faq_id: question.faq_id,
  }
}

function toPublicQuestion(question: MockQuestion): PublicQuestion {
  return { id: question.id, status: question.status, answer: question.answer }
}

function questionNow(state: MockCrewState, question: MockQuestion): string {
  const event = state.events.get(question.eventSlug)
  return event === undefined ? formatIso(Date.now(), '+00:00') : formatIso(eventNowMs(state, event), event.utcOffset)
}

/** Keywords of a new FAQ pair: the question's words of 4 or more letters, else all its words. */
function faqKeywords(q: string): string[] {
  const words = normalizeQuestion(q).trim().split(' ').filter((w) => w !== '')
  const significant = words.filter((w) => w.length >= 4)
  return significant.length > 0 ? significant : words
}

export function questionHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.get<{ id: string }>(route(binding, '/questions/:id'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const disabled = checkRole(state, 'concierge', locale)
      if (disabled !== null) return disabled

      const question = state.questions.get(params.id)
      if (question === undefined) return errorResponse(404, 'not_found', locale, { resource: 'question' })
      return jsonResponse(toPublicQuestion(question), locale)
    }),

    http.get<{ slug: string }>(route(binding, '/events/:slug/questions'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkRole(state, 'concierge', locale)
      if (denied !== null) return denied

      const status = new URL(request.url).searchParams.get('status')
      if (status !== null && status !== 'pending' && status !== 'answered') {
        return validationFailed([{ path: 'status', code: 'invalid' }], locale)
      }
      if (!state.events.has(params.slug)) return errorResponse(404, 'not_found', locale, { resource: 'event' })

      const questions = [...state.questions.values()]
        .filter((q) => q.eventSlug === params.slug && (status === null || q.status === status))
        .sort((a, b) => Date.parse(b.asked_at) - Date.parse(a.asked_at))
        .map(toOrganizerQuestion)
      return jsonResponse({ questions }, locale)
    }),

    http.post<{ id: string }>(route(binding, '/questions/:id/answer'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkRole(state, 'concierge', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const fields: FieldError[] = unknownFields(body, ['answer', 'add_to_faq'])
      const answerError = checkText(body, 'answer', 1, 2000)
      if (answerError !== null) fields.push(answerError)
      if (body.add_to_faq !== undefined && typeof body.add_to_faq !== 'boolean') {
        fields.push({ path: 'add_to_faq', code: 'invalid' })
      }
      if (fields.length > 0) return validationFailed(fields, locale)

      const question = state.questions.get(params.id)
      if (question === undefined) return errorResponse(404, 'not_found', locale, { resource: 'question' })
      if (question.status === 'answered') return errorResponse(409, 'question_already_answered', locale)

      const answer = body.answer as string
      question.status = 'answered'
      question.answer = answer
      question.answered_at = questionNow(state, question)

      if (body.add_to_faq === true) {
        // The pair is stored in the question's locale and answers the next matching question.
        const faqId = `faq_${question.id.slice(0, 10)}`
        question.faq_id = faqId
        state.faq.push({ id: faqId, match: [faqKeywords(question.q)], answer, locale: question.locale })
      }

      return jsonResponse(toOrganizerQuestion(question), locale)
    }),
  ]
}
